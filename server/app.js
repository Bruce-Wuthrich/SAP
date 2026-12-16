import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { validateContact, validateEstimate } from "./validation.js";

function corsOptions(allowedOrigins) {
  return {
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Origin not allowed"));
    },
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"],
  };
}

function enquiryHandler(validate, enquiryService) {
  return async (request, response, next) => {
    if (request.body?.website) {
      return response.status(202).json({ success: true });
    }

    const result = validate(request.body);
    if (!result.ok) {
      return response.status(400).json({
        error: "Please check the required fields.",
        fields: result.errors,
      });
    }

    try {
      const created = await enquiryService.create(result.data);
      return response.status(201).json({ success: true, ...created });
    } catch (error) {
      return next(error);
    }
  };
}

function bearerToken(request) {
  const authorization = request.get("authorization") ?? "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7).trim() || null : null;
}

function adminQuoteHandler(action, quoteService, authorizeStaff) {
  return async (request, response, next) => {
    try {
      const staff = await authorizeStaff(bearerToken(request), "quotes.send");
      const result = await action(quoteService, request, staff);
      return response.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  };
}

export function createApp({
  enquiryService,
  quoteService,
  authorizeStaff,
  allowedOrigins = [],
  enableRateLimit = true,
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors(corsOptions(allowedOrigins)));
  app.use(express.json({ limit: "32kb" }));

  if (enableRateLimit) {
    app.use(
      "/api",
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many requests. Please try again later." },
      }),
    );
  }

  app.get("/health", (_request, response) => response.json({ status: "ok" }));
  app.post("/api/contact", enquiryHandler(validateContact, enquiryService));
  app.post("/api/estimates", enquiryHandler(validateEstimate, enquiryService));
  if (quoteService && authorizeStaff) {
    app.post(
      "/api/admin/quotes/prepare",
      adminQuoteHandler(
        (service, request, staff) => service.prepare(request.body, staff),
        quoteService,
        authorizeStaff,
      ),
    );
    app.post(
      "/api/admin/quotes/:eventId/send",
      adminQuoteHandler(
        (service, request, staff) =>
          service.send({ ...request.body, eventId: request.params.eventId }, staff),
        quoteService,
        authorizeStaff,
      ),
    );
    app.post(
      "/api/admin/quotes/:quoteId/retry",
      adminQuoteHandler(
        (service, request, staff) => service.retry(request.params.quoteId, request.body, staff),
        quoteService,
        authorizeStaff,
      ),
    );
  }

  app.use((error, _request, response, _next) => {
    if (error instanceof SyntaxError && "body" in error) {
      return response.status(400).json({ error: "Invalid JSON body." });
    }
    if (error?.message === "Origin not allowed") {
      return response.status(403).json({ error: "Origin not allowed." });
    }
    if (Number.isInteger(error?.statusCode)) {
      return response.status(error.statusCode).json({
        error: error.message,
        ...(error.fields ? { fields: error.fields } : {}),
        ...(error.quoteId ? { quoteId: error.quoteId, reference: error.reference } : {}),
      });
    }
    return response.status(503).json({ error: "The service is temporarily unavailable." });
  });

  return app;
}
