// Arduino sketch preprocessing, ported from arduino-cli 1.1.1 (GPL-3.0):
//   internal/arduino/builder/sketch.go           sketchMergeSources
//   internal/arduino/builder/internal/preprocessor/ctags.go and internal/ctags/*.go
// Kept close to the Go code on purpose, quirks included, so the output matches arduino-cli's
// .ino.cpp byte for byte. The tools (cc1plus -E, ctags) are passed in, so this file has no I/O.
//
// shortcut: Go measures strings in bytes, JS in UTF-16 units; only differs for non-ASCII text
// in the few lines around a function header that ctags could not read fully. Upgrade if a
// sketch with non-ASCII comments there produces different prototypes than arduino-cli.

const includesArduinoH = /^\s*#\s*include\s*[<"]Arduino\.h[>"]/m

export function quoteString(s) {
  return '"' + s.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"'
}

/** sketchMergeSources: returns { lineOffset, merged } */
export function mergeSources(mainPath, mainSrc, others /* [[path, src]] sorted */) {
  let lineOffset = 0, merged = ''
  if (!includesArduinoH.test(mainSrc)) { merged += '#include <Arduino.h>\n'; lineOffset++ }
  merged += '#line 1 ' + quoteString(mainPath) + '\n' + mainSrc + '\n'
  lineOffset++
  for (const [p, src] of others) merged += '#line 1 ' + quoteString(p) + '\n' + src + '\n'
  return { lineOffset, merged }
}

// bufio.Scanner with ScanLines: no empty token after a final newline, strips a trailing \r
function scanLines(text) {
  if (text === '') return []
  const rows = text.split('\n')
  if (rows[rows.length - 1] === '') rows.pop()
  return rows.map(r => r.endsWith('\r') ? r.slice(0, -1) : r)
}

function parseString(line) {
  if (line.length < 1 || line[0] !== '"') return null
  let i = 1, res = ''
  for (;;) {
    if (i >= line.length) return null
    const c = line[i]
    if (c === '\\') { i++; if (i >= line.length) return null; res += line[i] }
    else if (c === '"') return { str: res, rest: line.slice(i + 1) }
    else res += c
    i++
  }
}

export function parseLineMarker(line) {
  const first = line.indexOf(' '); if (first < 0) return null
  const second = line.indexOf(' ', first + 1); if (second < 0) return null
  const a = line.slice(0, first), num = line.slice(first + 1, second), rest = line.slice(second + 1)
  if (a.length === 0 || a[0] !== '#') return null
  if (!/^[+-]?\d+$/.test(num)) return null
  const r = parseString(rest)
  if (r && (r.rest === '' || r.rest[0] === ' ')) return r.str
  return null
}

/** filterSketchSource: keep only lines that come from the sketch's .ino files */
export function filterSketchSource(source, sketchFiles /* Set of paths */) {
  let inSketch = false, filtered = ''
  for (const line of scanLines(source)) {
    const f = parseLineMarker(line)
    if (f !== null) inSketch = sketchFiles.has(f)
    if (inSketch) filtered += line + '\n'
  }
  return filtered
}

// ---- internal/ctags ----

const kindPrototype = 'prototype', kindFunction = 'function'
const keywordTemplate = 'template', keywordStatic = 'static', keywordExternC = 'extern "C"'
const knownTagKinds = { prototype: true, function: true }

const removeSpacesAndTabs = s => s.replaceAll(' ', '').replaceAll('\t', '')
const removeTralingSemicolon = s => s.slice(0, s.length - 1)
const removeEverythingAfterClosingRoundBracket = s => s.slice(0, s.indexOf(')') + 1)
const isHandled = t => !t.Class && !t.Struct && !t.Namespace
const tagIsUnknown = t => !knownTagKinds[t.Kind]

function removeComments(text, multilinecomment) {
  if (text.includes('//')) text = text.slice(0, text.indexOf('//'))
  if (text.includes('*/')) {
    if (text.includes('/*')) {
      text = text.slice(0, text.indexOf('/*')) + text.slice(text.indexOf('*/') + 1, text.length - 1)
    } else {
      text = text.slice(text.indexOf('*/') + 1, text.length - 1)
      multilinecomment = true
    }
  }
  if (multilinecomment) {
    if (text.includes('/*')) { text = text.slice(0, text.indexOf('/*')); multilinecomment = false }
    else text = ''
  }
  return [text, multilinecomment]
}

function parseTag(row) {
  const tag = { FunctionName: '', Kind: '', Line: 0, Code: '', Class: '', Struct: '', Namespace: '',
    Filename: '', Typeref: '', SkipMe: false, Signature: '', Prototype: '', PrototypeModifiers: '' }
  let parts = row.split('\t')
  tag.FunctionName = parts[0]
  tag.Filename = (parts[1] ?? '').replaceAll('\\\\', '\\')
  parts = parts.slice(2)
  let returntype = ''
  for (const part of parts) {
    if (!part.includes(':')) continue
    const colon = part.indexOf(':')
    const field = part.slice(0, colon), value = part.slice(colon + 1).trim()
    switch (field) {
      case 'kind': tag.Kind = value; break
      case 'line': tag.Line = /^[+-]?\d+$/.test(value) ? parseInt(value, 10) : 0; break
      case 'typeref': tag.Typeref = value; break
      case 'signature': tag.Signature = value; break
      case 'returntype': returntype = value; break
      case 'class': tag.Class = value; break
      case 'struct': tag.Struct = value; break
      case 'namespace': tag.Namespace = value; break
    }
  }
  tag.Prototype = returntype + ' ' + tag.FunctionName + tag.Signature + ';'
  if (row.includes('/^') && row.includes('$/;')) tag.Code = row.slice(row.indexOf('/^') + 2, row.indexOf('$/;'))
  return tag
}

/** Parser.Parse: returns { prototypes, firstFunctionLine }. readFile(path) gives a sketch file's text or null. */
export function parseCtags(ctagsOutput, mainFile, readFile) {
  const lines = path => { const t = readFile(path); return t === null ? null : scanLines(t) }
  const tags = ctagsOutput.split('\n').map(r => r.trim()).filter(r => r.length > 0).map(parseTag)
  const skipWhere = f => { for (const t of tags) if (!t.SkipMe) t.SkipMe = f(t) }

  function getFunctionProtoUntilTemplateToken(tag, code) {
    let line = 0
    const rows = lines(tag.Filename)
    if (rows) {
      let multi = false
      const buf = rows.slice(0, Math.max(0, Math.min(rows.length, tag.Line - 1)))
      line = buf.length
      while (line > 0 && !code.includes(keywordTemplate)) {
        line--
        let text; [text, multi] = removeComments(buf[line], multi)
        code = text + code
      }
    }
    return [code, line]
  }

  function getFunctionProtoWithNPreviousCharacters(tag, code, n) {
    const expectedPrototypeLen = code.length + n
    let line = 0
    const rows = lines(tag.Filename)
    if (rows) {
      let multi = false
      const buf = rows.slice(0, Math.max(0, Math.min(rows.length, tag.Line - 1)))
      line = buf.length
      while (line > 0 && code.length < expectedPrototypeLen) {
        line--
        let text; [text, multi] = removeComments(buf[line], multi)
        code = removeSpacesAndTabs(text + code)
      }
    }
    return [code, line]
  }

  function addPrototype(tag) {
    if (tag.Prototype.indexOf(keywordTemplate) === 0) {
      if (tag.Code.indexOf(keywordTemplate) === 0) {
        let code = tag.Code
        code = code.includes('{') ? code.slice(0, code.indexOf('{')) : code.slice(0, code.lastIndexOf(')') + 1)
        tag.Prototype = code + ';'
      } else {
        const [code] = getFunctionProtoUntilTemplateToken(tag, tag.Code)
        tag.Prototype = removeEverythingAfterClosingRoundBracket(code) + ';'
      }
      return
    }
    tag.PrototypeModifiers = ''
    if (tag.Code.includes(keywordStatic + ' ')) tag.PrototypeModifiers += ' ' + keywordStatic
    tag.PrototypeModifiers = tag.PrototypeModifiers.trim()
  }

  function prototypeAndCodeDontMatch(tag) {
    if (tag.SkipMe) return true
    let code = removeSpacesAndTabs(tag.Code)
    if (!code.includes(')')) {
      const rows = lines(tag.Filename)
      if (rows) {
        // Go: scans up to line tag.Line, then keeps reading until a ")" shows up (its line limit never advances)
        let multi = false, temp = ''
        let k = tag.Line - 1;
        [code, multi] = removeComments(rows[k] ?? '', multi)
        while (++k < rows.length && !temp.includes(')')) {
          [temp, multi] = removeComments(rows[k], multi)
          code += temp
        }
      }
    }
    code = removeSpacesAndTabs(code)
    const prototype = removeTralingSemicolon(removeSpacesAndTabs(tag.Prototype))
    let ret = code.indexOf(prototype)
    if (ret === -1) {
      code = removeEverythingAfterClosingRoundBracket(code)
      const n = prototype.indexOf(code)
      let line;
      [code, line] = getFunctionProtoWithNPreviousCharacters(tag, code, n)
      ret = code.indexOf(prototype)
      if (ret !== -1) tag.Line = line
    }
    return ret === -1
  }

  function findCLinkageLines() {
    const map = {}
    for (const tag of tags) {
      if (map[tag.Filename] !== undefined) break      // sic: Go breaks here, not continue
      const rows = lines(tag.Filename)
      if (!rows) continue
      map[tag.Filename] = [-1]
      let inScope = false, enteringScope = false, indentLevels = 0, line = 0
      const externCDecl = removeSpacesAndTabs(keywordExternC)
      for (const raw of rows) {
        line++
        const str = removeSpacesAndTabs(raw)
        if (str.length === 0) continue
        if (enteringScope) enteringScope = false
        if (str.includes(externCDecl)) {
          inScope = true
          if (str.length === externCDecl.length) enteringScope = true
        }
        if (inScope) map[tag.Filename].push(line)
        indentLevels += str.split('{').length - str.split('}').length
        if (indentLevels === 0 && !enteringScope) inScope = false
      }
    }
    return map
  }

  skipWhere(tagIsUnknown)
  skipWhere(t => !isHandled(t))
  for (const t of tags) if (!t.SkipMe) addPrototype(t)
  // removeDefinedProtypes
  const defined = new Set(tags.filter(t => t.Kind === kindPrototype).map(t => t.Prototype))
  for (const t of tags) if (defined.has(t.Prototype)) t.SkipMe = true
  // skipDuplicates
  const seen = new Set()
  for (const t of tags) {
    if (!seen.has(t.Prototype) && !t.SkipMe) seen.add(t.Prototype)
    else t.SkipMe = true
  }
  skipWhere(prototypeAndCodeDontMatch)
  // fixCLinkageTagsDeclarations
  const cl = findCLinkageLines()
  for (const t of tags) {
    if ((cl[t.Filename] || []).includes(t.Line) && !t.PrototypeModifiers.includes(keywordExternC)) {
      t.PrototypeModifiers = t.PrototypeModifiers + ' ' + keywordExternC
    }
  }

  const prototypes = tags.filter(t => t.Prototype.trim() !== '' && !t.SkipMe).map(t => ({
    FunctionName: t.FunctionName, File: t.Filename, Prototype: t.Prototype, Modifiers: t.PrototypeModifiers, Line: t.Line,
  }))

  // findLineWhereToInsertPrototypes
  const firstFunctionAtLine = () => {
    for (const t of tags) if (!tagIsUnknown(t) && isHandled(t) && t.Kind === kindFunction && t.Filename === mainFile) return t.Line
    return -1
  }
  const firstFunctionPointerUsedAsArgument = () => {
    const fns = tags.filter(t => t.Kind === kindFunction && !t.SkipMe)
    for (const t of tags) {
      for (const f of fns) {
        if (t.Line !== f.Line && t.Code.includes('&' + f.FunctionName)) return t.Line
        if (t.Line !== f.Line && t.Code.includes('(' + f.FunctionName + ')')) return t.Line
      }
    }
    return -1
  }
  const a = firstFunctionAtLine(), b = firstFunctionPointerUsedAsArgument()
  let firstFunctionLine
  if (a !== -1 && b !== -1) firstFunctionLine = a < b ? a : b
  else if (a !== -1) firstFunctionLine = a
  else if (b !== -1) firstFunctionLine = b
  else firstFunctionLine = 0
  return { prototypes, firstFunctionLine }
}

function composePrototypeSection(line, prototypes) {
  if (prototypes.length === 0) return ''
  const rows = []
  for (const p of prototypes) {
    if (p.Prototype.includes('=')) continue                // signatureContainsaDefaultArg
    rows.push('#line ' + p.Line + ' ' + quoteString(p.File))
    rows.push((p.Modifiers !== '' ? p.Modifiers + ' ' : '') + p.Prototype)
  }
  return rows.join('\n') + '\n#line ' + line + ' ' + quoteString(prototypes[0].File) + '\n'
}

/** The tail of PreprocessSketchWithCtags: inserts the prototypes into the merged source. */
export function insertPrototypes(merged, lineOffset, prototypes, firstFunctionLine) {
  if (firstFunctionLine === -1) firstFunctionLine = 0
  const source = merged.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
  const sourceRows = source.split('\n')
  if (firstFunctionLine > sourceRows.length - 1) return merged   // isFirstFunctionOutsideOfSource: file left as is
  const insertionLine = firstFunctionLine + lineOffset - 1
  const firstFunctionChar = sourceRows.slice(0, insertionLine).join('\n').length + 1
  return source.slice(0, firstFunctionChar) + composePrototypeSection(firstFunctionLine, prototypes) + source.slice(firstFunctionChar)
}

export const CTAGS_ARGS = ['-u', '--language-force=c++', '-f', '-', '--c++-kinds=svpf', '--fields=KSTtzns', '--line-directives']

/**
 * Full arduino-cli preprocessing of a sketch's .ino files.
 * @param files     {path: text} of the sketch (absolute virtual paths)
 * @param mainPath  path of the main .ino
 * @param tools     { gccE(mergedSource) -> Promise<{code, out, log}>, ctags(text) -> Promise<string> }
 * @returns {Promise<{ source: string, log: string } | { error: string }>}
 */
export async function preprocessSketch(files, mainPath, tools) {
  const others = Object.keys(files).filter(p => p !== mainPath && p.endsWith('.ino')).sort().map(p => [p, files[p]])
  const { lineOffset, merged } = mergeSources(mainPath, files[mainPath], others)
  const e = await tools.gccE(merged)
  if (e.code !== 0) return { error: e.log, merged }
  const sketchFiles = new Set([mainPath, ...others.map(o => o[0])])
  const filtered = filterSketchSource(e.out, sketchFiles)
  const tagsOut = await tools.ctags(filtered)
  const read = p => (p in files ? files[p] : null)
  const { prototypes, firstFunctionLine } = parseCtags(tagsOut, mainPath, read)
  return { source: insertPrototypes(merged, lineOffset, prototypes, firstFunctionLine), log: e.log }
}
