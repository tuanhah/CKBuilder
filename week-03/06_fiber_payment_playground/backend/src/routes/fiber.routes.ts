import { Router } from "express";
import {
  getNodeInfo,
  getChannels,
  getPeers,
  createInvoice,
  sendPayment,
  getPayment,
  getInvoice,
} from "../services/fiber.service";

const router = Router();

router.param("node", (_req, res, next, node) => {
  if (node !== "alice" && node !== "bob") {
    res.status(400).json({ error: "Invalid node" });
    return;
  }
  next();
});

router.get("/nodes", async (_req, res, next) => {
  try {
    const [alice, bob] = await Promise.all([
      getNodeInfo("alice"),
      getNodeInfo("bob"),
    ]);
    res.json({ alice, bob });
  } catch (error) {
    next(error);
  }
});

router.get("/channels/:node", async (req, res, next) => {
  try {
    res.json(await getChannels(req.params.node as "alice" | "bob"));
  } catch (error) {
    next(error);
  }
});

router.get("/peers/:node", async (req, res, next) => {
  try {
    res.json(await getPeers(req.params.node as "alice" | "bob"));
  } catch (error) {
    next(error);
  }
});

router.post("/invoice/:node", async (req, res, next) => {
  try {
    const { amount, description } = req.body;

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000) {
      res.status(400).json({ error: "Invalid amount" });
      return;
    }

    res.json(await createInvoice(
      req.params.node as "alice" | "bob",
      amount,
      String(description || "Fiber Playground").slice(0, 200)
    ));
  } catch (error) {
    next(error);
  }
});

router.post("/payment/:node", async (req, res, next) => {
  try {
    const { invoice } = req.body;

    if (typeof invoice !== "string" || !invoice.startsWith("fibt")) {
      res.status(400).json({ error: "Invalid testnet invoice" });
      return;
    }

    res.json(await sendPayment(
      req.params.node as "alice" | "bob",
      invoice
    ));
  } catch (error) {
    next(error);
  }
});

router.get("/payment/:node/:hash", async (req, res, next) => {
  try {
    res.json(await getPayment(
      req.params.node as "alice" | "bob",
      req.params.hash
    ));
  } catch (error) {
    next(error);
  }
});

router.get("/invoice/:node/:hash", async (req, res, next) => {
  try {
    res.json(await getInvoice(
      req.params.node as "alice" | "bob",
      req.params.hash
    ));
  } catch (error) {
    next(error);
  }
});

export default router;
