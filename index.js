const axios = require('axios');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require("qrcode-terminal");

const https = require('https');

const client = new Client({
    authStrategy: new LocalAuth(),
});

const httpsAgent = new https.Agent({
    rejectUnauthorized: false,
});

const API_URL = 'http://localhost:3000';
const authenticatedUsers = new Map();

client.on("qr", (qr) => {
    qrcode.generate(qr, { small: true });
    console.log("QR code received, scan please!");
});

client.on("ready", () => {
    console.log("Client is ready!");
});

client.on("message_create", async (message) => {
    const userId = message.from;
    
    console.log(`Message from ${userId}: ${message.body}`);

    // Ignore group messages and status updates
    if (userId.includes('@g.us') || userId === 'status@broadcast') {
        return;
    }

    // Register command (solo pide password)
    if (message.body.toLowerCase().startsWith('!register')) {
        const password = message.body.replace('!register', '').trim();
        
        if (!password) {
            return message.reply("The format is: !register <password>\n\nExample: !register mypass123");
        }

        try {
            const response = await axios.post(`${API_URL}/api/auth/wpp-register`, {
                phone: userId,
                password: password
            });

            authenticatedUsers.set(userId, response.data.token);

            return message.reply(
                `Register completed, now you can use the music bot.`
            );
        } catch (error) {
            console.error("Registration error:", error.response?.data || error.message);
            const errorMsg = error.response?.data?.message || 'Unknown error';
            return message.reply(`Registration failed: ${errorMsg}`);
        }
    }

    // Login command
    if (message.body.toLowerCase().startsWith('!login')) {
        const password = message.body.replace('!login', "").trim();

        if (!password) {
            return message.reply("The format for the login is: !login <password>\n\nExample: !login mypass123");
        }

        try {
            const response = await axios.post(`${API_URL}/api/auth/wpp-login`, {
                phone: userId,
                password: password
            });

            authenticatedUsers.set(userId, response.data.token);

            return message.reply(
                `Login succesfull lil crickosillo, you can now use the music bot!`
            );
        } catch (error) {
            console.error("Login error:", error.response?.data || error.message);
            return message.reply("Login failed. Check your password or register first with !register <password>");
        }
    }

    // Check session command
    if (message.body.toLowerCase() === '!session') {
        const token = authenticatedUsers.get(userId);

        if (!token) {
            return message.reply(
                "There's no active session for you."
            );
        }

        try {
            const response = await axios.get(`${API_URL}/api/auth/me`, {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            return message.reply(
                `*Session Active*`
            );
        } catch (error) {
            authenticatedUsers.delete(userId);
            return message.reply("Session expired. Please login again with !login <password>");
        }
    }

    // Logout command
    if (message.body.toLowerCase() === '!logout') {
        const hadSession = authenticatedUsers.has(userId);
        authenticatedUsers.delete(userId);
        
        if (hadSession) {
            return message.reply("*Logged out successfully*\n\nSee you later! 👋");
        } else {
            return message.reply("You weren't logged in.");
        }
    }

    // Protected command example
    if (message.body.toLowerCase() === '!protected') {
        const token = authenticatedUsers.get(userId);

        if (!token) {
            return message.reply(
                "You're not authenticated. Please login first with !login <password>"
            );
        }

        try {
            const response = await axios.get(`${API_URL}/api/protected`, {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            return message.reply(
                `This content is only visible to authenticated users!`
            );
        } catch (error) {
            authenticatedUsers.delete(userId);
            return message.reply("Session expired or invalid. Please login again.");
        }
    }

    // ...existing code...

    const searchSong = /^Search song (.+)/i;
    if (searchSong.test(message.body.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
        const token = authenticatedUsers.get(userId);

        if (!token) {
            return message.reply(
                "You need to be authenticated to search songs.\n\n" +
                "Please login with: !login <password>"
            );
        }

        const query = message.body.replace(/^search song/i, "").trim();
        
        try {
            // Usar iTunes API
            const res = await axios.get(`https://itunes.apple.com/search`, {
                params: {
                    term: query,
                    media: 'music',
                    entity: 'song',
                    limit: 1
                }
            });
            
            const data = res.data;

            console.log("query:", query, "results:", data.resultCount);

            if (data.results && data.results.length > 0) {
                const track = data.results[0];

                const reply = `*${track.trackName}*\n\n` +
                             `Artist: ${track.artistName}\n` +
                             `Album: ${track.collectionName}\n` +
                             `Year: ${track.releaseDate ? new Date(track.releaseDate).getFullYear() : 'N/A'}\n` +
                             `Duration: ${Math.floor(track.trackTimeMillis / 60000)}:${String(Math.floor((track.trackTimeMillis % 60000) / 1000)).padStart(2, '0')}\n` +
                             `Genre: ${track.primaryGenreName}\n\n` +
                             `Listen: ${track.trackViewUrl}`;

                console.log("Song found:", track.trackName);

                // Enviar portada del álbum
                if (track.artworkUrl100) {
                    try {
                        console.log("Downloading cover image...");
                        const highResArtwork = track.artworkUrl100.replace('100x100', '600x600');
                        
                        const coverResponse = await axios.get(highResArtwork, { 
                            responseType: 'arraybuffer',
                            timeout: 10000
                        });
                        
                        const coverBase64 = Buffer.from(coverResponse.data).toString('base64');
                        const coverMedia = new MessageMedia('image/jpeg', coverBase64, 'cover.jpg');

                        await client.sendMessage(message.from, coverMedia, { caption: reply });
                        console.log("Cover image sent successfully");
                    } catch (imgError) {
                        console.error("Error downloading cover:", imgError.message);
                        await client.sendMessage(message.from, reply);
                    }
                } else {
                    await client.sendMessage(message.from, reply);
                }

            } else {
                await client.sendMessage(message.from, "No results found for your search. Try with different keywords.");
            }
        } catch (error) {
            console.error("Search error:", error.message);
            return client.sendMessage(message.from, "An error occurred while searching. Please try again later.");
        }
    }
});

client.initialize();