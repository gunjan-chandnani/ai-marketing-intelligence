import argon2 from "argon2";
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { loginSchema, registerSchema, type Me } from "@ami/shared";
import { config } from "../config.ts";
import { Membership, Organization, User } from "../db/models.ts";
import { ApiError, parse } from "../lib/http.ts";
import { ensureDemo } from "./demo.ts";

// Verifying against a dummy hash keeps response time the same for unknown emails.
const dummyHash = argon2.hash("not-a-real-password");

function startSession(req: Request, data: { userId: string; orgId: string; readOnly: boolean }) {
  return new Promise<void>((resolve, reject) => {
    // A new session ID on sign-in prevents session fixation.
    req.session.regenerate((error) => {
      if (error) return reject(error);
      Object.assign(req.session, data);
      req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
    });
  });
}

export function authRouter(aiName: string | null) {
  const router = Router();
  const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, skip: () => config.test });

  router.post("/register", limiter, async (req, res) => {
    const input = parse(registerSchema, req.body);
    if (await User.exists({ email: input.email })) {
      throw new ApiError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }
    const user = await User.create({
      email: input.email,
      name: input.name,
      passwordHash: await argon2.hash(input.password),
    });
    const org = await Organization.create({ name: input.organizationName });
    await Membership.create({ userId: user._id, orgId: org._id });
    await startSession(req, { userId: user.id, orgId: org.id, readOnly: false });
    res.status(201).json({ ok: true });
  });

  router.post("/login", limiter, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await User.findOne({ email: input.email });
    const valid = await argon2.verify(user?.passwordHash ?? (await dummyHash), input.password);
    const membership = user && valid ? await Membership.findOne({ userId: user._id }) : null;
    if (!user || !membership) throw new ApiError(401, "BAD_CREDENTIALS", "Email or password is incorrect");
    await startSession(req, { userId: user.id, orgId: String(membership.orgId), readOnly: false });
    res.json({ ok: true });
  });

  router.post("/demo", limiter, async (req, res) => {
    const { userId, orgId } = await ensureDemo();
    await startSession(req, { userId, orgId, readOnly: true });
    res.json({ ok: true });
  });

  router.post("/logout", (req, res) => {
    req.session.destroy(() => {
      res.clearCookie("ami.sid").json({ ok: true });
    });
  });

  router.get("/me", async (req, res) => {
    const { userId, orgId, readOnly } = req.session;
    const [user, org] = await Promise.all([User.findById(userId), Organization.findById(orgId)]);
    if (!userId || !user || !org) throw new ApiError(401, "NOT_SIGNED_IN", "Please sign in");
    const me: Me = {
      user: { name: user.name!, email: user.email },
      organization: { name: org.name },
      readOnly: Boolean(readOnly),
      ai: aiName ? { name: aiName, sampleOnly: config.AI_CLIENT_DATA === "sample" } : null,
    };
    res.json(me);
  });

  return router;
}
