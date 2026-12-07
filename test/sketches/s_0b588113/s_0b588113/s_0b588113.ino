     void setup() {
        pinMode(13, OUTPUT); // Set pin 13 as an OUTPUT
     }

     void loop() {
       digitalWrite(13, HIGH);   // Turn the LED on
       delay(1000);              // Wait for a second
       digitalWrite(13, LOW);    // Turn the LED off
       delay(1000);              // Wait for a second
     }
     