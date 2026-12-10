import mongoose, { type Types } from 'mongoose';
import { AUDIT_VIAS, type AuditActor, type AuditVia } from '../../Utils/domain/audit.ts';

export interface StoredAuditEvent {
    _id: Types.ObjectId;
    at: Date;
    action: string;
    actor: AuditActor;
    via: AuditVia;
    target: { discordId?: string; taskId?: string; taskTitle?: string; keyId?: string; keyName?: string };
    reason?: string;
    change?: Record<string, unknown>;
    context: Record<string, string>;
}

const auditEventSchema = new mongoose.Schema<StoredAuditEvent>(
    {
        at: { type: Date, required: true },
        action: { type: String, required: true },
        actor: {
            kind: { type: String, required: true, enum: ['member', 'api', 'system'] },
            id: String,
            name: String,
        },
        via: { type: String, required: true, enum: AUDIT_VIAS },
        target: {
            discordId: String,
            taskId: String,
            taskTitle: String,
            keyId: String,
            keyName: String,
        },
        reason: String,
        change: mongoose.Schema.Types.Mixed,
        context: { type: Map, of: String },
    },
    { versionKey: false, strict: 'throw' },
);

auditEventSchema.index({ 'target.discordId': 1, at: -1, _id: 1 });
auditEventSchema.index({ action: 1, at: -1 });
auditEventSchema.index({ 'actor.id': 1, at: -1 });

export default mongoose.model<StoredAuditEvent>('AuditEvent', auditEventSchema);
