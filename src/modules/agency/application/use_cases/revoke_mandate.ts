import type { Actor } from '../../../../shared/application/ports.ts';
import { notFound } from '../../../../shared/kernel/errors.ts';
import type { MandateId } from '../../../../shared/kernel/ids.ts';
import type { MandateSnapshot } from '../../domain/mandate.ts';
import type { AgencyContext } from '../ports.ts';

/** The owner takes a mandate back. */
export const revokeMandate =
    (ctx: AgencyContext) =>
    async (actor: Actor, id: MandateId): Promise<MandateSnapshot> => {
        const mandate = await ctx.mandates.findById(id);
        if (!mandate) {
            throw notFound('Mandate', id);
        }
        mandate.revoke(actor.accountId);
        await ctx.mandates.save(mandate);
        return mandate.toSnapshot();
    };
