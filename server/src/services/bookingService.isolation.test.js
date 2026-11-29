// LB2: Integrationstest. Schwerpunkt: Transaktionen (CRUD)
// Vitest-Skript für Test T-009 (Isolation)

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/connection.js";
import { createBookings } from "./bookingService.js";
import { SeatBroadcaster } from "./seatBroadcast.js";
import { RecordInvalid } from "../errors.js";

// öffnet Verbindung zu Datenbank `kinoarena_test`
const db = createDb("test");

const NOW = new Date("2026-11-29T09:00:00Z");

let annaID = null;
let benID = null;
let movieID = null;
let auditoriumID = null;
let showtimeID = null;
let seatA1ID = null;

// Vor jedem Test: A1 ist frei, keine Buchungen, keine Reservierungen
beforeEach(async () => {
    await db("bookings").del();
    await db("seat_holds").del();
    await db("showtimes").del();
    await db("seats").del();
    await db("auditoria").del();
    await db("movies").del();
    await db("users").del();

    [annaID] = await db("users").insert({
        email_address: "anna@example.com",
        name: "Anna Kundin",
        password_digest: "nicht-benutzt"
    });

    [benID] = await db("users").insert({
        email_address: "ben@example.com",
        name: "Ben Kunde",
        password_digest: "nicht-benutzt"
    });

    [movieID] = await db("movies").insert({
        title: "Blade Runner 2099",
        description: "Testfilm für T-009",
        duration_minutes: 142
    });

    [auditoriumID] = await db("auditoria").insert({
        name: "Saal 2 – Studio",
        total_seats: 1
    });

    [seatA1ID] = await db("seats").insert({
        auditorium_id: auditoriumID,
        row: "A",
        number: 1
    });

    [showtimeID] = await db("showtimes").insert({
        movie_id: movieID,
        auditorium_id: auditoriumID,
        start_time: new Date("2027-01-31T18:00:00Z"),
        price: 15
    });
});

// `afterAll()` läuft einmal, nachdem alle Tests der Datei fertig sind.
afterAll(async () => {
    await db.destroy(); // schliesst DB-Verbindung
});

// Hilfsfunktion: ein User bucht Platz A1
function bookA1(userID) {
    return createBookings({
        db,
        broadcaster: new SeatBroadcaster(), // wird nach erfolgreicher Buchung gebraucht
        now: NOW,
        user: { id: userID },
        showtimeId: showtimeID,
        seatIds: [seatA1ID]
    });
}

describe("T-009 Isolation", () => {
    it("lässt bei zwei gleichzeitigen Buchungen von A1 nur eine zu", async () => {
        // Ausführen: Anna und Ben buchen A1 gleichzeitig
        const results = await Promise.allSettled([bookA1(annaID), bookA1(benID)]);

        // Prüfen 1: genau eine Buchung gelingt, eine scheitert
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);

        // Prüfen 2: Die zweite scheitert an der Prüfung im Code (= Sperre hat gewirkt),
        // nicht erst am Unique-Index der Datenbank (das wäre RecordNotUnique)
        expect(rejected[0].reason).toBeInstanceOf(RecordInvalid);
        expect(rejected[0].reason.errors.on("seat_id")).toEqual(["ist für diese Vorstellung bereits gebucht"]);
        console.log("Status:", results.map((r) => r.status));
        console.log("Fehler:", rejected[0].reason.name, "–", rejected[0].reason.message);

        // Prüfen 3: In bookings steht genau eine Buchung für A1, und zwar vom Gewinner
        const bookings = await db("bookings").where({ showtime_id: showtimeID, seat_id: seatA1ID });
        expect(bookings).toHaveLength(1);
        const winnerID = results[0].status === "fulfilled" ? annaID : benID;
        expect(bookings[0].user_id).toBe(winnerID);
        console.table(bookings, ["id", "user_id", "seat_id"]);
    });
});