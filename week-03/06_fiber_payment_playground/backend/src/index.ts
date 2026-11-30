import "dotenv/config";
import express from "express";
import type { ErrorRequestHandler } from "express";
import cors from "cors";
import fiberRoutes from "./routes/fiber.routes";

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors({
  origin: [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ],
}));

app.use(express.json({ limit: "16kb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    network: "CKB Testnet",
    service: "Fiber Payment Playground",
  });
});

app.use("/api/fiber", fiberRoutes);

const errorHandler: ErrorRequestHandler = (
  err, _req, res, _next
) => {
  res.status(400).json({
    error: err instanceof Error ? err.message : "Unknown error",
  });
};

app.use(errorHandler);

app.listen(PORT, "127.0.0.1", () => {
  console.log("========================================");
  console.log("Fiber Payment Playground Backend");
  console.log("Network: CKB Testnet");
  console.log(`Server: http://127.0.0.1:${PORT}`);
  console.log("Alice RPC: 8227");
  console.log("Bob RPC: 8237");
  console.log("========================================");
});
