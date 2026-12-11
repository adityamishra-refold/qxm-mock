// Vercel serverless entry point. vercel.json rewrites every API path here;
// req.url keeps the original path, so the same router serves both local and hosted.
import { handle } from '../src/app.js';

export default function handler(req, res) {
  return handle(req, res);
}
