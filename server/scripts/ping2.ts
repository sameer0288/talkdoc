import { GoogleGenAI } from "@google/genai";
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
for (const id of ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-2.5-flash", "gemini-3.5-flash-lite"]) {
  const t = Date.now();
  try {
    const r = await ai.models.generateContent({ model: id, contents: "Say OK", config: { maxOutputTokens: 200 } });
    console.log("OK  ", id, JSON.stringify(r.text?.slice(0, 10)), Date.now() - t, "ms");
  } catch (e) { console.log("FAIL", id, String((e as Error).message).replace(/\s+/g, " ").slice(0, 120)); }
}
