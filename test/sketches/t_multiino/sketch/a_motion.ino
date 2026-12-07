int pos = 0;
void step() { pos++; digitalWrite(13, pos & 1); }
