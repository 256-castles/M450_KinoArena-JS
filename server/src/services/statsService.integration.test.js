// LB2: Integrationstest. Schwerpunkt: Datenintegrität
// Vitest-Skript für Test T-013 (Auslastungsstatistik mit echter Datenbank)

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createDb } from "../db/connection.js";
import { occupancyStats } from "./statsService.js";

// öffnet Verbindung zu Datenbank `kinoarena_test`
const db = createDb("test");

let annaID = null;
let movieID = null;
let auditoriumID = null;
let showtimeVollID = null;  // Vorstellung mit 2 von 4 Plätzen gebucht
let showtimeLeerID = null;  // Vorstellung ohne Buchungen
const seatIDs = [];

// Vor jedem Test: 1 Saal mit 4 Plätzen, 2 Vorstellungen, 2 Buchungen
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

    [movieID] = await db("movies").insert({
        title: "Blade Runner 2099",
        description: "Testfilm für T-013",
        duration_minutes: 142
    });

    [auditoriumID] = await db("auditoria").insert({
        name: "Saal 2 – Studio",
        total_seats: 4
    });

    // Plätze A1 bis A4 einzeln einfügen und IDs sammeln
    seatIDs.length = 0;
    for (const number of [1, 2, 3, 4]) {
        const [id] = await db("seats").insert({ auditorium_id: auditoriumID, row: "A", number });
        seatIDs.push(id);
    }

    [showtimeVollID] = await db("showtimes").insert({
        movie_id: movieID,
        auditorium_id: auditoriumID,
        start_time: new Date("2027-01-31T18:00:00Z"),
        price: 15
    });

    [showtimeLeerID] = await db("showtimes").insert({
        movie_id: movieID,
        auditorium_id: auditoriumID,
        start_time: new Date("2027-01-31T21:00:00Z"),
        price: 15
    });

    // 2 Buchungen in der ersten Vorstellung (A1 und A2)
    for (const seatID of [seatIDs[0], seatIDs[1]]) {
        await db("bookings").insert({
            user_id: annaID,
            showtime_id: showtimeVollID,
            seat_id: seatID,
            qr_code_token: randomUUID(),
            total_price: 15
        });
    }
});

// `afterAll()` läuft einmal, nachdem alle Tests der Datei fertig sind.
afterAll(async () => {
    await db.destroy(); // schliesst DB-Verbindung
});

describe("T-013 Auslastungsstatistik", () => {
    it("berechnet die Auslastung aus den echten Datensätzen", async () => {
        // Ausführen: Statistik direkt aus der Test-Datenbank berechnen
        const stats = await occupancyStats(db);
        console.log("Statistik:", stats);

        // Prüfen: Vorstellung 1 = 2/4 = 0.5, Vorstellung 2 = 0/4 = 0
        expect(stats).toEqual({
            showtimeCount: 2,   // beide Vorstellungen gezählt, auch die leere
            average: 0.25,      // (0.5 + 0) / 2
            median: 0.25,       // Mitte zwischen 0 und 0.5
            min: 0,             // leere Vorstellung
            max: 0.5            // halb volle Vorstellung
        });
    });
});