import { Router } from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import { z } from "zod";
import { KnowledgeDoc, DOC_TYPES } from "../models/Document.js";
import { requireAuth, requireRestaurant, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { config, ROLE_RANK, type Role } from "../config.js";
import type mongoose from "mongoose";
import { AppError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { ingestFile, removeDocumentIndex } from "../services/ai.js";
import { writeAudit } from "../middleware/audit.js";

fs.mkdirSync(config.uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadDir),
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function parseJsonArray<T>(value: string | undefined, label: string, schema: z.ZodType<T[]>, fallback: T[]) {
  if (!value) return fallback;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new AppError(400, `${label} must be a valid JSON array`, "VALIDATION");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new AppError(400, `${label} contains invalid values`, "VALIDATION");
  return result.data;
}

export const documentsRouter = Router();
documentsRouter.use(requireAuth, requireRestaurant);

function visible(doc: { applicableRoles: string[]; departments?: string[] }, role: Role, department = "") {
  const roleVisible = role === "admin" || doc.applicableRoles.includes(role) || doc.applicableRoles.some((r) => ROLE_RANK[r as Role] <= ROLE_RANK[role]);
  const departmentVisible = role === "admin" || !doc.departments?.length || doc.departments.some((value) => value.toLowerCase() === department.toLowerCase());
  return roleVisible && departmentVisible;
}

documentsRouter.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const q = String(req.query.q ?? "");
    const type = String(req.query.type ?? "");
    const filter: Record<string, unknown> = { restaurantId: req.tenantId, status: { $ne: "archived" } };
    if (!ROLE_RANK[req.user!.role] || ROLE_RANK[req.user!.role] < ROLE_RANK.manager) filter.status = "published";
    if (type) filter.type = type;
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ title: rx }, { code: rx }, { tags: rx }, { classification: rx }];
    }
    const docs = await KnowledgeDoc.find(filter).sort({ updatedAt: -1 });
    res.json({ documents: docs.filter((d) => visible(d, req.user!.role, req.user!.department)) });
  } catch (e) {
    next(e);
  }
});

documentsRouter.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const doc = await KnowledgeDoc.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!doc) throw new NotFoundError("Document not found");
    if (!visible(doc, req.user!.role, req.user!.department)) throw new ForbiddenError();
    if (doc.status !== "published" && ROLE_RANK[req.user!.role] < ROLE_RANK.manager) throw new NotFoundError("Document not found");
    res.json({ document: doc });
  } catch (e) {
    next(e);
  }
});

documentsRouter.post(
  "/",
  requireRole("manager"),
  upload.single("file"),
  async (req: AuthedRequest, res, next) => {
    let fileIsReferenced = false;
    try {
      if (!req.file) throw new AppError(400, "File is required", "VALIDATION");
      const body = z
        .object({
          title: z.string().trim().min(1).max(200),
          code: z.string().trim().min(1).max(80),
          type: z.enum(DOC_TYPES),
          version: z.string().trim().min(1).max(40).default("1.0"),
          applicableRoles: z.string().optional(),
          departments: z.string().optional(),
          tags: z.string().optional(),
          reviewDate: z.string().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid review date").optional(),
        })
        .parse(req.body);

      const applicableRoles = parseJsonArray(body.applicableRoles, "Applicable roles", z.array(z.enum(["staff", "chef", "manager", "admin"])).max(4), ["staff", "chef", "manager", "admin"]);
      const departments = parseJsonArray(body.departments, "Departments", z.array(z.string().trim().min(1).max(80)).max(50), []);
      const tags = parseJsonArray(body.tags, "Tags", z.array(z.string().trim().min(1).max(80)).max(50), []);
      const checksum = crypto.createHash("sha256").update(fs.readFileSync(req.file.path)).digest("hex");

      let doc = await KnowledgeDoc.findOne({ code: body.code, restaurantId: req.tenantId });
      if (doc) {
        doc.currentVersion = body.version;
        doc.title = body.title;
        doc.type = body.type;
        doc.applicableRoles = applicableRoles;
        doc.departments = departments;
        doc.tags = tags;
        if (body.reviewDate) doc.reviewDate = new Date(body.reviewDate);
        doc.versions.push({
          version: body.version,
          storageKey: req.file.path,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          checksum,
          extractedChars: 0,
          chunkCount: 0,
          uploadedBy: req.user!.id as unknown as mongoose.Types.ObjectId,
          createdAt: new Date(),
        });
        await doc.save();
        fileIsReferenced = true;
      } else {
        doc = await KnowledgeDoc.create({
          restaurantId: req.tenantId,
          title: body.title,
          code: body.code,
          type: body.type,
          status: "published",
          currentVersion: body.version,
          applicableRoles,
          departments,
          tags,
          reviewDate: body.reviewDate ? new Date(body.reviewDate) : null,
          classification: body.type,
          createdBy: req.user!.id,
          versions: [
            {
              version: body.version,
              storageKey: req.file.path,
              originalName: req.file.originalname,
              mimeType: req.file.mimetype,
              checksum,
              extractedChars: 0,
              chunkCount: 0,
              uploadedBy: req.user!.id,
              createdAt: new Date(),
            },
          ],
        });
        fileIsReferenced = true;
      }

      let ingestMeta: Record<string, unknown> = {};
      try {
        ingestMeta = (await ingestFile({
          documentId: doc.id,
          restaurantId: req.tenantId!,
          version: body.version,
          title: body.title,
          code: body.code,
          type: body.type,
          applicableRoles,
          departments,
          filePath: req.file.path,
          mimeType: req.file.mimetype,
        })) as Record<string, unknown>;
        const last = doc.versions[doc.versions.length - 1];
        last.extractedChars = Number(ingestMeta.extracted_chars ?? 0);
        last.chunkCount = Number(ingestMeta.chunk_count ?? 0);
        if (ingestMeta.classification) doc.classification = String(ingestMeta.classification);
        await doc.save();
      } catch (err) {
        ingestMeta = { warning: err instanceof Error ? err.message : "ingest failed" };
      }

      await writeAudit(req, "document.upload", "document", { code: doc.code, version: body.version });
      res.status(201).json({ document: doc, ingest: ingestMeta });
    } catch (e) {
      if (req.file && !fileIsReferenced) fs.rmSync(req.file.path, { force: true });
      next(e);
    }
  },
);

documentsRouter.patch("/:id", requireRole("manager"), async (req: AuthedRequest, res, next) => {
  try {
    const doc = await KnowledgeDoc.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!doc) throw new NotFoundError();
    const body = z
      .object({
        status: z.enum(["draft", "published", "archived"]).optional(),
        reviewDate: z.string().datetime().nullable().optional(),
        applicableRoles: z.array(z.enum(["staff", "chef", "manager", "admin"])).max(4).optional(),
        departments: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
        tags: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
      })
      .parse(req.body);
    const previous = {
      status: doc.status,
      applicableRoles: [...doc.applicableRoles],
      departments: [...doc.departments],
      tags: [...doc.tags],
      reviewDate: doc.reviewDate,
    };
    Object.assign(doc, body);
    if (body.reviewDate !== undefined) doc.reviewDate = body.reviewDate ? new Date(body.reviewDate) : null;
    const refreshIndex = body.status !== undefined || body.applicableRoles !== undefined || body.departments !== undefined;
    let indexChanged = false;
    try {
      if (refreshIndex && doc.status !== "published") {
        await removeDocumentIndex(doc.id, req.tenantId!);
        indexChanged = true;
      } else if (refreshIndex && doc.status === "published") {
        const version = doc.versions.find((item) => item.version === doc.currentVersion);
        if (!version || !fs.existsSync(version.storageKey)) throw new Error("Current source file is missing; upload the document again to rebuild its AI index.");
        await ingestFile({
          documentId: doc.id,
          restaurantId: req.tenantId!,
          version: version.version,
          title: doc.title,
          code: doc.code,
          type: doc.type,
          applicableRoles: doc.applicableRoles,
          departments: doc.departments,
          filePath: version.storageKey,
          mimeType: version.mimeType,
        });
        indexChanged = true;
      }
      await doc.save();
    } catch (error) {
      doc.status = previous.status;
      doc.applicableRoles = previous.applicableRoles;
      doc.departments = previous.departments;
      doc.tags = previous.tags;
      doc.reviewDate = previous.reviewDate;
      await doc.save().catch(() => undefined);
      if (indexChanged) {
        try {
          if (previous.status === "published") {
            const version = doc.versions.find((item) => item.version === doc.currentVersion);
            if (version && fs.existsSync(version.storageKey)) await ingestFile({
              documentId: doc.id,
              restaurantId: req.tenantId!,
              version: version.version,
              title: doc.title,
              code: doc.code,
              type: doc.type,
              applicableRoles: previous.applicableRoles,
              departments: previous.departments,
              filePath: version.storageKey,
              mimeType: version.mimeType,
            });
          } else {
            await removeDocumentIndex(doc.id, req.tenantId!);
          }
        } catch {
          /* Keep the original error; operators can reupload to rebuild the index. */
        }
      }
      throw error;
    }
    await writeAudit(req, "document.update", "document", { id: doc.id, ...body });
    res.json({ document: doc });
  } catch (e) {
    next(e);
  }
});
