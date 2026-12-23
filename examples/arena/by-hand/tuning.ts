/** What a player sees, in metres. */
export const sight = { within: 16, inMist: 3 };

/** How the game feels on a bad connection, in seconds and metres. */
export const feel = { othersLate: 0.1, lookBack: 0.35, slideUpTo: 1.5 };

/** How strangers become a match, and when they are gone, in seconds. */
export const waiting = { signal: 0.15, skillApart: 100, widerEvery: 10, widerBy: 50, botsAfter: 45 };
export const leaving = { noticedAfter: 3, botAfter: 10, teamGoneAfter: 30 };
