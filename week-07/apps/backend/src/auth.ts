import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../../../packages/shared/src/index.js";

// Local demo role check via x-demo-role header (not production auth).

export interface RequestWithRole extends Request {
  demoRole?: UserRole;
  demoUserId?: string;
}

const ROLE_TO_USER: Record<UserRole, string> = {
  organiser: "demo-organiser",
  attendee: "demo-attendee",
  merchant: "demo-merchant",
};

export function attachDemoRole(req: RequestWithRole, _res: Response, next: NextFunction): void {
  const raw = String(req.header("x-demo-role") || "attendee").toLowerCase();
  if (raw === "organiser" || raw === "attendee" || raw === "merchant") {
    req.demoRole = raw;
    req.demoUserId = ROLE_TO_USER[raw];
  } else {
    req.demoRole = "attendee";
    req.demoUserId = ROLE_TO_USER.attendee;
  }
  next();
}

export function requireRole(...allowed: UserRole[]) {
  return (req: RequestWithRole, res: Response, next: NextFunction): void => {
    const role = req.demoRole ?? "attendee";
    if (!allowed.includes(role)) {
      res.status(403).json({
        error: `Forbidden: role '${role}' is not permitted for this action (requires ${allowed.join(" or ")}).`,
      });
      return;
    }
    next();
  };
}
