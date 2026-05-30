const { GoogleGenerativeAI } = require("@google/generative-ai");
const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);
async function run() {
  const models = await genAI.getModels();
  // v1 doesn't have getModels exposed easily? Wait, let's use fetch.
}
run();
