       void setup() {
         pinMode(13, OUTPUT);
         Serial.begin(9600); // Start serial communication at 9600 bps
       }

       void loop() {
         if (Serial.available() > 0) {
           int state = Serial.read() - '0'; // Read the incoming byte and subtract '0' to get the integer value
           digitalWrite(13, state);
           delay(1000);
         }
       }
       