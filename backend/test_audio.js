require('dotenv').config();
const fs = require('fs/promises');
const { runAgentAudio, initializeAgent } = require('./agent');

async function test() {
  await initializeAgent((msg) => console.log("[Frontend Message]:", msg));
  const buffer = await fs.readFile('temp.wav');
  const base64Audio = buffer.toString('base64');
  console.log("Sending audio to Gemini 2.5...");
  const response = await runAgentAudio(base64Audio, 'audio/wav', (msg) => console.log("[Frontend Message]:", msg));
  console.log("Gemini Response:", response);
}
test();
