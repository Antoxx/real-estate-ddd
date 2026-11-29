import { AggregateRoot, type Snapshot } from '../../../shared/kernel/aggregate_root.ts';
import { invariant } from '../../../shared/kernel/errors.ts';
import { newId, type AccountId, type PropertyId } from '../../../shared/kernel/ids.ts';
import { assertValidDetails, type PropertyDetails } from './property_details.ts';

export type Address = {
    country: string;
    city: string;
    street: string;
    building: string;
    unit?: string;
};

export type PropertySnapshot = {
    ownerId: AccountId;
    address: Address;
    details: PropertyDetails;
} & Snapshot<PropertyId>;

/** A piece of real estate and its current owner. Offers for it live in the listing context. */
export class Property extends AggregateRoot<PropertyId> {
    #owner: AccountId;

    private constructor(
        id: PropertyId,
        version: number,
        owner: AccountId,
        readonly address: Address,
        readonly details: PropertyDetails,
    ) {
        super(id, version);
        this.#owner = owner;
    }

    /** Registers a property for its owner after checking the address and the details. */
    static register(input: { ownerId: AccountId; address: Address; details: PropertyDetails }): Property {
        invariant(
            [input.address.country, input.address.city, input.address.street, input.address.building].every(
                (part) => part.trim().length > 0,
            ),
            'invalid_property',
            'Address needs a country, a city, a street and a building',
        );
        assertValidDetails(input.details);
        return new Property(newId(), 0, input.ownerId, input.address, input.details);
    }

    /** Rebuilds the aggregate from a stored snapshot. No rule is checked: the data was valid when saved. */
    static restore(s: PropertySnapshot): Property {
        return new Property(s.id, s.version, s.ownerId, s.address, s.details);
    }

    get ownerId(): AccountId {
        return this.#owner;
    }

    /** Changes the owner; called only when a purchase deal closes. */
    transferOwnership(newOwnerId: AccountId): void {
        invariant(newOwnerId !== this.#owner, 'same_owner', 'The property already belongs to this account');
        this.#owner = newOwnerId;
    }

    /** The plain-data form that repositories store and use cases return. */
    toSnapshot(): PropertySnapshot {
        return {
            id: this.id,
            version: this.version,
            ownerId: this.#owner,
            address: this.address,
            details: this.details,
        };
    }
}
