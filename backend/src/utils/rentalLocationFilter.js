import { rentalSearchTerms } from '../../../shared/rentalLocations.mjs';

export function rentalLocationFilter(location) {
    const terms = rentalSearchTerms(location);
    const mode = 'insensitive';
    if (!terms) return { location: { contains: location, mode } };

    return {
        OR: terms.flatMap((term) => [
            { location: { equals: term, mode } },
            { location: { startsWith: term + ',', mode } },
            { location: { endsWith: ', ' + term, mode } },
            { location: { endsWith: ',' + term, mode } },
            { location: { contains: ', ' + term + ',', mode } },
            { location: { contains: ',' + term + ',', mode } },
        ]),
    };
}
