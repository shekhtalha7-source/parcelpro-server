import "express";
import type { IUser } from "../models/User.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: IUser;
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}