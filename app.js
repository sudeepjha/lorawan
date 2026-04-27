require('dotenv').config();
const express = require('express');
const session = require('express-session');
const { createClient } = require('@supabase/supabase-js');
const app = express();

// 1. Initialize Supabase
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// 2. Middleware Setup
app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static('public'));

// 3. Session Configuration
app.use(session({
    secret: 'rgit_iot_project_2026',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false } // Set to true if you move to HTTPS
}));

// --- AUTHENTICATION ROUTES ---

app.get('/', (req, res) => res.render('login'));
app.get('/register', (req, res) => res.render('register'));

app.post('/register', async (req, res) => {
    const { email, password } = req.body;
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return res.send("Error: " + error.message);
    res.send("Registration successful! Verify your email then login.");
});

app.post('/login', async (req, res) => {
    const { email, password } = req.body;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) return res.send("Login Failed: " + error.message);

    // Store the unique user ID in the session
    req.session.userId = data.user.id;
    res.redirect('/dashboard');
});

// --- DASHBOARD ROUTE ---

app.get('/dashboard', async (req, res) => {
    // Safety Check: If not logged in, go back to login page
    if (!req.session.userId) return res.redirect('/');

    // Fetch logs only belonging to this specific user
    const { data: logs, error } = await supabase
        .from('nodes')
        .select('*')
        .eq('owner_id', req.session.userId)
        .order('created_at', { ascending: false });

    if (error) return res.send("Database Error: " + error.message);

    // Instead of sending just the ID, let's get the user object
     const { data: { user } } = await supabase.auth.getUser(); 
    res.render('dashboard', { user: user.email, logs: logs });
});

// --- HARDWARE API (FOR YOUR GATEWAY) ---

app.post('/api/log', async (req, res) => {
    // We now expect the Gateway to tell us who owns this data
    const { node_id, air_quality, soil_moisture, owner_uuid, secret_key } = req.body;

    if (secret_key !== "my_viva_secret") return res.status(401).send("Unauthorized");

    const { error } = await supabase
        .from('nodes') // Updated table name
        .insert([{ 
            node_id, 
            air_quality, 
            soil_moisture, 
            owner_id: owner_uuid // Dynamic ID from the request
        }]);

    if (error) return res.status(500).send(error.message);
    res.send("Success");
});

// --- LOGOUT ---
app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

// 4. Start Server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});

const mqtt = require('mqtt');

// 1. Connect to the Broker (e.g., TTN or a local Mosquitto broker)
const client = mqtt.connect('mqtt://your-broker-address'); 

client.on('connect', () => {
    console.log("Connected to MQTT Broker");
    // 2. Subscribe to your node's data topic
    client.subscribe('v3/your-app-id/devices/+/up'); 
});

client.on('message', async (topic, message) => {
    // 3. Convert the buffer to a JSON object
    const payload = JSON.parse(message.toString());
    
    // 4. Extract your MQ135 and Soil values from the payload
    // Note: The structure depends on how your Gateway/Network server formats it
    const { air_quality, soil_moisture, node_id } = payload.uplink_message.decoded_payload;

    console.log(`MQTT Data Received from ${node_id}: Air ${air_quality}, Soil ${soil_moisture}`);

    // 5. Save to Supabase (Reuse your logic)
    await supabase.from('nodes').insert([{ 
        node_id: node_id, 
        air_quality: air_quality, 
        soil_moisture: soil_moisture,
        owner_id: "fdd51d76-e7f1-4d61-9c17-bf4b3316f06e" 
    }]);
});
//const mqtt = require('mqtt');
// Connect to the broker (Change 'localhost' to your Pi's IP if not on the same machine)
const mqttClient = mqtt.connect('mqtt://localhost'); 

mqttClient.on('connect', () => {
    console.log("Connected to Pi MQTT Broker");
    // Subscribe to all sensor and alert data from Node 01
    mqttClient.subscribe('node/01/#'); 
});

// We need an object to temporarily store incoming data fragments
let currentData = {
    node_id: '01',
    air_quality: 0,
    soil_moisture: 0
};

mqttClient.on('message', async (topic, message) => {
    const value = message.toString();
    console.log(`MQTT [${topic}] -> ${value}`);

    // Update our local object based on which topic arrived
    if (topic.includes('sensors/mq135/percent')) {
        currentData.air_quality = parseFloat(value);
    } 
    else if (topic.includes('sensors/soil/percent')) {
        currentData.soil_moisture = parseFloat(value);
        
        // Once we get the soil data (usually the last in your script), 
        // we save the complete "packet" to Supabase
        await saveToDatabase(currentData);
    }
});

async function saveToDatabase(data) {
    const { error } = await supabase
        .from('nodes')
        .insert([{ 
            node_id: data.node_id, 
            air_quality: data.air_quality, 
            soil_moisture: data.soil_moisture, 
            owner_id: "fdd51d76-e7f1-4d61-9c17-bf4b3316f06e" 
        }]);
    
    if (error) console.error("Supabase Save Error:", error.message);
    else console.log("LoRa Packet Persisted to Cloud");
}