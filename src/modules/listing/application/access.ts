import { toLocalDate } from '../../../shared/kernel/dates.ts';
import type { AccountId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';
import type { ListedProperty, ListingContext } from './ports.ts';

/** The owner manages offers for their property; so does an agent whose agency holds a mandate. */
export async function canManage(
    ctx: Pick<ListingContext, 'mandates' | 'clock'>,
    accountId: AccountId,
    property: ListedProperty,
    offerType: OfferType,
): Promise<boolean> {
    if (property.ownerId === accountId) {
        return true;
    }
    return ctx.mandates.canActFor({
        accountId,
        propertyId: property.id,
        offerType,
        on: toLocalDate(ctx.clock.now()),
    });
}
