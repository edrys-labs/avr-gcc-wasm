int add(int a, int b);
struct Point { int x, y; int sum() { return x + y; } };
class Led { public: void on(); };
void Led::on() { digitalWrite(13, HIGH); }
namespace util { int clampi(int v) { return v < 0 ? 0 : v; } }
void setup() { Serial.begin(9600); Serial.println(add(1, 2)); Led l; l.on(); }
void loop() { Point p{1, 2}; Serial.println(p.sum() + util::clampi(-1)); }
int add(int a, int b) { return a + b; }
