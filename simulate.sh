#!/bin/bash

# PASTE YOUR ACTUAL UUID HERE
USER_UUID="fdd51d76-e7f1-4d61-9c17-bf4b3316f06e"

while true
do
  # Generate random values to simulate sensor fluctuations
  # Air Quality (PPM) between 350 and 450
  AIR=$(( ( RANDOM % 100 )  + 350 ))
  
  # Soil Moisture (%) between 60 and 80
  SOIL=$(( ( RANDOM % 20 )  + 60 ))
  
  echo "Sending Packet: Air=$AIR PPM, Soil=$SOIL% for User: $USER_UUID"
  
  # The curl command now includes the owner_uuid
  curl -s -X POST http://localhost:3000/api/log \
       -H "Content-Type: application/json" \
       -d "{
         \"node_id\": \"1\", 
         \"air_quality\": $AIR, 
         \"soil_moisture\": $SOIL, 
         \"owner_uuid\": \"$USER_UUID\", 
         \"secret_key\": \"my_viva_secret\"
       }"
  
  echo -e "\n-----------------------------------"
  echo "Done. Waiting 5 seconds for next LoRa burst..."
  sleep 5
done
