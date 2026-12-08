TIKTOK LIVE SOUND ALERT - BACKEND
Default TikTok username: mouse6415

WHAT THIS DOES
- Runs a Node.js backend.
- Connects to a publicly accessible TikTok LIVE using the username.
- Sends follow, like, gift, comment and share events to the HTML page over WebSocket.
- Accepts the HTML's WebSocket commands:
  {"action":"connect","url":"mouse6415"}
  {"action":"disconnect"}

DEPLOY ON RENDER
1. Upload this folder's contents to a GitHub repository.
2. In Render, choose New -> Web Service and connect that repository.
3. Set:
   Runtime: Node
   Build Command: npm install
   Start Command: npm start
4. Deploy and wait until the service says Live.
5. Open the service URL, for example https://your-service.onrender.com/health
   If it returns JSON with "ok": true, the backend is running.
6. In the HTML's Backend Connection field, enter:
   wss://your-service.onrender.com
   Replace the hostname with your actual Render hostname.
7. TikTok username field can be mouse6415 or @mouse6415.

IMPORTANT
- This uses tiktok-live-connector, an unofficial community library, not an official TikTok API. TikTok can change its systems and break compatibility.
- The creator must currently be LIVE for the connection to succeed.
- Render free services may sleep when idle and take time to wake up.
- Do not put passwords, cookies, or TikTok login credentials in this project.
- The backend does not store TikTok account credentials.
