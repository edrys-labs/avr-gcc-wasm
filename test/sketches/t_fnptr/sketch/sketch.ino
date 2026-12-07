#include <Arduino.h>
typedef void (*cb_t)(void);
cb_t handlers[] = { &onA, onB };
void callIt(void (*f)(void)) { f(); }
void setup() { attachInterrupt(0, onA, RISING); callIt(&onB); }
void loop() {}
void onA() { }
void onB() { }
