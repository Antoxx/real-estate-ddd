import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { localDate, type LocalDate } from '../../../shared/kernel/dates.ts';
import { conflict, forbidden, invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type AgencyId, type MandateId, type PropertyId } from '../../../shared/kernel/ids.ts';
import type { OfferType } from '../../../shared/kernel/published_language.ts';

export type MandateSnapshot = {
    propertyId: PropertyId;
    grantedBy: AccountId;
    agencyId: AgencyId;
    offerTypes: OfferType[];
    validUntil: LocalDate;
    isRevoked: boolean;
} & Snapshot<MandateId>;

/** The owner's instruction that lets an agency offer one property for the listed kinds of deals. */
export class Mandate extends AggregateRoot<MandateId> {
    #isRevoked: boolean;

    private constructor(
        id: MandateId,
        version: number,
        readonly propertyId: PropertyId,
        readonly grantedBy: AccountId,
        readonly agencyId: AgencyId,
        readonly offerTypes: readonly OfferType[],
        readonly validUntil: LocalDate,
        isRevoked: boolean,
    ) {
        super(id, version);
        this.#isRevoked = isRevoked;
    }

    /** The owner lets an agency offer the property; the mandate must not end in the past. */
    static grant(input: {
        propertyId: PropertyId;
        grantedBy: AccountId;
        agencyId: AgencyId;
        offerTypes: OfferType[];
        validUntil: string;
        today: LocalDate;
    }): Mandate {
        invariant(input.offerTypes.length > 0, 'invalid_mandate', 'A mandate covers at least one offer type');
        const validUntil = localDate(input.validUntil);
        invariant(validUntil >= input.today, 'invalid_mandate', 'A mandate must not end in the past');
        return new Mandate(
            newId(),
            0,
            input.propertyId,
            input.grantedBy,
            input.agencyId,
            [...new Set(input.offerTypes)],
            validUntil,
            false,
        );
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: MandateSnapshot): Mandate {
        return new Mandate(
            s.id,
            s.version,
            s.propertyId,
            s.grantedBy,
            s.agencyId,
            s.offerTypes,
            s.validUntil,
            s.isRevoked,
        );
    }

    /** Only the owner who granted the mandate takes it back. */
    revoke(by: AccountId): void {
        if (by !== this.grantedBy) {
            throw forbidden('Only the owner who granted the mandate revokes it');
        }
        if (this.#isRevoked) {
            throw conflict('mandate_revoked', 'The mandate is already revoked');
        }
        this.#isRevoked = true;
    }

    /** A mandate dies with the ownership: after a sale the previous owner's mandates stop working. */
    allows(offerType: OfferType, on: LocalDate, currentOwnerId: AccountId): boolean {
        return (
            !this.#isRevoked &&
            on <= this.validUntil &&
            this.grantedBy === currentOwnerId &&
            this.offerTypes.includes(offerType)
        );
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): MandateSnapshot {
        return {
            id: this.id,
            version: this.version,
            propertyId: this.propertyId,
            grantedBy: this.grantedBy,
            agencyId: this.agencyId,
            offerTypes: [...this.offerTypes],
            validUntil: this.validUntil,
            isRevoked: this.#isRevoked,
        };
    }
}
