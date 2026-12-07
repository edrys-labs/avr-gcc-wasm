// calls before definitions: needs generated prototypes
void setup() { Serial.begin(9600); helper(3); twice<int>(4); sq(2.0f); }
void loop() { blinkAt(13, 100); }
static int helper(int x) { return x * 2; }
template <typename T> T twice(T v) { return v + v; }
template <typename T>
T thrice(T v) { return v * 3; }
float sq(float v) { return v * v; }
void blinkAt(int pin, int ms = 200) { digitalWrite(pin, HIGH); delay(ms); digitalWrite(pin, LOW); }
