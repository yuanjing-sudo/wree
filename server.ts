import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "50mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "EDUAI",
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim())
  });
});

// Fail clearly instead of making every AI route return an opaque provider error.
app.use("/api/gemini", (_req, res, next) => {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    return res.status(503).json({
      error: "AI is not configured. Add GEMINI_API_KEY to the server environment and restart the service."
    });
  }
  next();
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

const decisionsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// Helper for formatting API errors
function formatApiError(error: any): string {
  const msg = error.message || String(error);
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return "Rate limit or quota exceeded (429 RESOURCE_EXHAUSTED). Please select a billing-enabled API key in Settings > Secrets or check your quota at https://aistudio.google.com/docs/rate-limits.";
  }
  return msg;
}

// 1. Streaming AI Tutor Chat Endpoint
app.post("/api/gemini/chat-stream", async (req, res) => {
  try {
    const { messages, educationLevel = "High School", teachingMode = "Explain", useSearch = false } = req.body;
    
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages array is required." });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const systemInstruction = `You are EDUAI, an elite personal learning assistant and expert tutor. 
Target Student Educational Level: ${educationLevel}.
Teaching Approach Mode: ${teachingMode}.
Guidelines:
- Adapt explanations, vocabulary, and depth to the student's educational level (${educationLevel}).
- Strictly follow the teaching mode (${teachingMode}).
- Format equations in LaTeX ($...$ or $$...$$) and code with markdown syntax.`;

    const chatHistory = messages.slice(0, -1).map((m: any) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.content }]
    }));

    const lastMessage = messages[messages.length - 1].content;

    const chat = ai.chats.create({
      model: "gemini-4-hydrogen",
      config: {
        systemInstruction,
        ...(useSearch ? { tools: [{ googleSearch: {} }] } : {})
      },
      history: chatHistory
    });

    const streamResponse = await chat.sendMessageStream({ message: lastMessage });
    for await (const chunk of streamResponse) {
      res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
    }
    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error: any) {
    console.error("Error in chat stream:", error);
    const friendlyMsg = formatApiError(error);
    res.write(`data: ${JSON.stringify({ error: friendlyMsg })}\n\n`);
    res.end();
  }
});

// 2. Embedding Generation Endpoint (`gemini-embedding-2`)
app.post("/api/gemini/embed", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Text is required for embedding." });
    }

    const response = await ai.models.embedContent({
      model: "gemini-embedding-2",
      contents: text
    });

    res.json({ embedding: response.embeddings?.[0]?.values || [] });
  } catch (error: any) {
    console.error("Error in embedContent:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});

// 3. Document Analysis & Retrieval with Citations
app.post("/api/gemini/analyze-document", async (req, res) => {
  try {
    const { prompt, documentText, fileBase64, mimeType = "application/pdf" } = req.body;

    const parts: any[] = [];
    if (fileBase64) {
      parts.push({
        inlineData: {
          mimeType: mimeType,
          data: fileBase64
        }
      });
    }

    const fullPrompt = `Analyze the provided document or text in detail. Provide section/page-level citations and direct extracts where relevant.
${documentText ? `Document Text:\n${documentText}\n\n` : ""}
Question / Task: ${prompt || "Summarize this document, extract key concepts, and provide page-level citations for major findings."}`;

    parts.push({ text: fullPrompt });

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: { parts },
      config: {
        systemInstruction: "You are an expert academic research assistant. Provide rigorous analysis with precise section and page-level citations."
      }
    });

    res.json({ text: response.text || "Analysis complete." });
  } catch (error: any) {
    console.error("Error in document analysis:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});

// 4. Learning Studio Content Generation
app.post("/api/gemini/generate-content", async (req, res) => {
  try {
    const { topic, contentType, educationLevel = "High School", subject = "General" } = req.body;

    const prompt = `Generate comprehensive educational content of type "${contentType}" for subject "${subject}" on topic "${topic}".
Educational Level: ${educationLevel}
Return structured JSON with title, summary, contentSections, keyDefinitions, and practiceQuestions.`;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        systemInstruction: "You are an expert curriculum professor. Return valid JSON matching the requested structure.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            contentSections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  heading: { type: Type.STRING },
                  body: { type: Type.STRING }
                }
              }
            },
            keyDefinitions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  term: { type: Type.STRING },
                  definition: { type: Type.STRING }
                },
                required: ["term", "definition"]
              }
            },
            practiceQuestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  answer: { type: Type.STRING },
                  explanation: { type: Type.STRING }
                },
                required: ["question", "answer", "explanation"]
              }
            }
          }
        }
      }
    });

    res.json(JSON.parse(response.text || "{}"));
  } catch (error: any) {
    console.error("Error in generate-content:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});

// 5. Decisions API Endpoint (`gemini-decision-1`)
app.post("/api/gemini/decide", async (req, res) => {
  try {
    const { input, questions } = req.body;
    const result = await decisionsAi.decisions.create({
      model: "gemini-decision-1",
      input: input || "Evaluate submission.",
      questions: questions || {
        is_correct: {
          type: "noul",
          instructions: "Is this student work correct?"
        }
      }
    });
    res.json(result);
  } catch (error: any) {
    console.error("Error in Decisions API:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});

// 6. Image Generation Endpoint (`gemini-nano-banana-3`)
app.post("/api/gemini/generate-image", async (req, res) => {
  try {
    const { prompt, aspectRatio = "1:1" } = req.body;
    if (!prompt?.trim()) {
      return res.status(400).json({ error: "An image prompt is required." });
    }

    const response = await ai.models.generateContent({
      model: "gemini-nano-banana-3",
      contents: prompt,
      config: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio }
      }
    });

    let imageUrl = "";
    const candidate = response.candidates?.[0];
    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.inlineData) {
          imageUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        }
      }
    }

    res.json({ text: response.text, imageUrl });
  } catch (error: any) {
    console.error("Error in image generation:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});


// 7. Specialised AI Study Tools (essay, mathematics, and code)
app.post("/api/gemini/specialized-assist", async (req, res) => {
  try {
    const { taskType = "essay", inputContent, educationLevel = "High School" } = req.body;
    if (typeof inputContent !== "string" || !inputContent.trim()) {
      return res.status(400).json({ error: "Please enter content for the AI tool to work on." });
    }

    const taskInstructions: Record<string, string> = {
      essay: "Give constructive essay feedback: assess the argument, structure, evidence, clarity, and grammar. Explain improvements and provide a short revised example only where useful. Preserve the student's own voice.",
      math: "Solve the mathematics problem step by step. Show the reasoning, define symbols, check the result, and point out common mistakes.",
      code: "Review the code or programming question. Identify bugs, explain why they occur, and provide a corrected, readable solution with a brief explanation."
    };
    const instructions = taskInstructions[String(taskType)] || taskInstructions.essay;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: inputContent,
      config: {
        systemInstruction: `You are EDUAI, a careful educational assistant for a ${educationLevel} student. ${instructions} Be accurate, age-appropriate, and explicit when information is uncertain.`
      }
    });

    res.json({ text: response.text || "The model returned an empty response." });
  } catch (error: any) {
    console.error("Error in specialised AI tool:", error);
    res.status(500).json({ error: formatApiError(error) });
  }
});

// Setup Vite middleware for development
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve(__dirname, "dist", "index.html"));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`EDUAI server running on http://localhost:${PORT}`);
  });
}

startServer();
