import { Router } from "express";
import { z } from "zod";
import { Incident } from "../models/Incident.js";
import { KnowledgeDoc } from "../models/Document.js";
import { User } from "../models/User.js";
import { requireAuth, requireRestaurant, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { AppError, ForbiddenError, NotFoundError } from "../utils/errors.js";
import { indexIncident, similarIncidents } from "../services/ai.js";
import { writeAudit } from "../middleware/audit.js";

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth, requireRestaurant);

incidentsRouter.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const incidents = await Incident.find({ restaurantId: req.tenantId })
      .populate("reportedBy", "name role")
      .populate("assignedTo", "name role")
      .sort({ createdAt: -1 })
      .limit(200);
    res.json({ incidents });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const incident = await Incident.findOne({ _id: req.params.id, restaurantId: req.tenantId })
      .populate("reportedBy", "name role email")
      .populate("assignedTo", "name role")
      .populate("verifiedBy", "name role")
      .populate("relatedDocumentIds", "title code currentVersion")
      .populate("similarIncidentIds", "title status equipment severity");
    if (!incident) throw new NotFoundError();
    res.json({ incident });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().min(1),
        description: z.string().min(1),
        equipment: z.string().default(""),
        department: z.string().default("kitchen"),
        severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
        source: z.enum(["manual", "assistant", "iot_sim"]).default("manual"),
        relatedDocumentIds: z.array(z.string()).optional(),
      })
      .parse(req.body);

    const relatedDocumentIds = body.relatedDocumentIds ?? [];
    if (relatedDocumentIds.length) {
      const documents = await KnowledgeDoc.find({ _id: { $in: relatedDocumentIds }, restaurantId: req.tenantId }).select("_id");
      if (documents.length !== new Set(relatedDocumentIds).size) throw new ForbiddenError("Related documents must belong to this restaurant");
    }

    const incident = await Incident.create({
      ...body,
      restaurantId: req.tenantId,
      reportedBy: req.user!.id,
    });

    try {
      const similar = (await similarIncidents({
        description: `${body.title}. ${body.description}`,
        restaurantId: req.tenantId!,
        role: req.user!.role,
        excludeId: incident.id,
      })) as { matches?: { incident_id: string }[] };
      const ids = (similar.matches ?? []).map((m) => m.incident_id).filter(Boolean);
      if (ids.length) {
        incident.similarIncidentIds = ids as unknown as typeof incident.similarIncidentIds;
        await incident.save();
      }
    } catch {
      /* similar search is best-effort */
    }

    await writeAudit(req, "incident.create", "incident", { id: incident.id, severity: incident.severity });
    res.status(201).json({ incident });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.post("/:id/assign", requireRole("manager"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ assignedTo: z.string() }).parse(req.body);
    const assignee = await User.findOne({ _id: body.assignedTo, restaurantId: req.tenantId, active: true });
    if (!assignee) throw new ForbiddenError("Assignee must be an active member of this restaurant");
    const incident = await Incident.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!incident) throw new NotFoundError();
    if (!["open", "assigned", "in_progress"].includes(incident.status)) throw new AppError(409, "Only active incidents can be assigned", "INVALID_STATE");
    incident.assignedTo = body.assignedTo as unknown as typeof incident.assignedTo;
    incident.status = "assigned";
    await incident.save();
    await writeAudit(req, "incident.assign", "incident", { id: incident.id });
    res.json({ incident });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.post("/:id/progress", async (req: AuthedRequest, res, next) => {
  try {
    const incident = await Incident.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!incident) throw new NotFoundError();
    if (req.user!.role !== "admin" && req.user!.role !== "manager" && String(incident.assignedTo) !== req.user!.id) {
      throw new ForbiddenError("Only the assigned user or a manager can update this incident");
    }
    if (!["assigned", "in_progress"].includes(incident.status)) throw new AppError(409, "Assign this incident before starting work", "INVALID_STATE");
    incident.status = "in_progress";
    await incident.save();
    await writeAudit(req, "incident.progress", "incident", { id: incident.id });
    res.json({ incident });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.post("/:id/resolve", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        cause: z.string().min(1),
        actionTaken: z.string().min(1),
        resolution: z.string().min(1),
      })
      .parse(req.body);
    const incident = await Incident.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!incident) throw new NotFoundError();
    if (req.user!.role !== "admin" && req.user!.role !== "manager" && String(incident.assignedTo) !== req.user!.id) {
      throw new ForbiddenError("Only the assigned user or a manager can resolve this incident");
    }
    if (!["assigned", "in_progress"].includes(incident.status)) throw new AppError(409, "Only an assigned incident in progress can be resolved", "INVALID_STATE");
    Object.assign(incident, body);
    incident.status = "resolved";
    incident.resolvedAt = new Date();
    await incident.save();
    await writeAudit(req, "incident.resolve", "incident", { id: incident.id });
    res.json({ incident });
  } catch (e) {
    next(e);
  }
});

incidentsRouter.post("/:id/verify", requireRole("manager"), async (req: AuthedRequest, res, next) => {
  try {
    const incident = await Incident.findOne({ _id: req.params.id, restaurantId: req.tenantId });
    if (!incident) throw new NotFoundError();
    if (incident.status !== "resolved") throw new AppError(409, "Resolve this incident before manager verification", "INVALID_STATE");
    incident.status = "verified";
    incident.verifiedBy = req.user!.id as unknown as typeof incident.verifiedBy;
    incident.verifiedAt = new Date();
    await incident.save();
    try {
      await indexIncident({
        incidentId: incident.id,
        restaurantId: req.tenantId!,
        title: incident.title,
        description: incident.description,
        cause: incident.cause,
        actionTaken: incident.actionTaken,
        resolution: incident.resolution,
        equipment: incident.equipment,
        status: incident.status,
      });
    } catch {
      /* index is best-effort */
    }
    await writeAudit(req, "incident.verify", "incident", { id: incident.id });
    res.json({ incident });
  } catch (e) {
    next(e);
  }
});
