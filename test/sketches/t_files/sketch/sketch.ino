#include "util.h"
void setup() { Serial.begin(9600); Serial.println(triple(3)); Serial.println(cadd(1, 2)); }
void loop() { report(); }
void report() { Serial.println(millis()); }
