import { z } from "zod";

// The CSP forbids `new Function`, which zod would try (and catch) to compile faster parsers:
// say so up front, so it doesn't probe and the browser doesn't report a violation per page.
z.config({ jitless: true });
