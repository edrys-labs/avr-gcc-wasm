/* block comment before
   the first function */
unsigned long
measure(int pin,
        int samples)
{
  unsigned long s = 0;
  for (int i = 0; i < samples; i++) s += analogRead(pin);
  return s;
}
void setup() { Serial.begin(115200); }   // trailing comment
void loop() { Serial.println(measure(A0, 4)); }
#if 0
void neverCompiled() {}
#endif
#if 1
void compiledIn(int a) { (void)a; }
#endif
