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
// --- MQTT CONFIGURATION ---
const mqtt = require('mqtt');

const mqttOptions = {
    host: 'e34b9dfa57cf4d49bab641befb106395.s1.eu.hivemq.cloud',
    port: 8883,
    protocol: 'mqtts',
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    clientId: 'nodejs_gateway_' + Math.random().toString(16).slice(2)
};

const client = mqtt.connect(mqttOptions);

client.on('connect', () => {
    console.log("Connected to HiveMQ Cloud");
    client.subscribe('node/01/#');
});

client.on('error', (err) => {
    console.error("MQTT Error:", err.message);
});

client.on('disconnect', () => {
    console.warn("MQTT disconnected");
});

// accumulate data per packet
let currentData = {
    node_id: '01',
    air_quality: 0,
    soil_moisture: 0
};

client.on('message', async (topic, message) => {
    const value = message.toString();
    console.log(`MQTT [${topic}] -> ${value}`);

    if (topic.includes('sensors/mq135/percent')) {
        currentData.air_quality = parseFloat(value);
    }
    else if (topic.includes('sensors/soil/percent')) {
        currentData.soil_moisture = parseFloat(value);
        await saveToDatabase(currentData);
    }
});

async function saveToDatabase(data) {
    const { error } = await supabase
        .from('nodes')
        .insert([{
            node_id:       data.node_id,
            air_quality:   data.air_quality,
            soil_moisture: data.soil_moisture,
            owner_id:      "fdd51d76-e7f1-4d61-9c17-bf4b3316f06e"
        }]);

    if (error) console.error("Supabase Save Error:", error.message);
    else console.log("LoRa Packet saved to Supabase");
}
