extern "C" void cfunc(void) { }
extern "C" {
  int cfunc2(int a) { return a; }
}
void setup() { cfunc(); cfunc2(1); later(); }
void loop() {}
void later() {}
