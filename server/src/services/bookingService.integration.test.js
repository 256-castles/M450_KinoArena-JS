// LB2: Integrationstest. Schwerpunkt: Transaktionen (CRUD)
// Vitest-Skript für Test T-008

import { afterAll, describe, it, expect, beforeEach} from "vitest";
import { createDb } from "../db/connection.js";
import { randomUUID } from "node:crypto";
import { createBookings } from "./bookingService.js";
import { RecordInvalid } from "../errors.js";

// öffnet Verbindung zu Datenbank `kinoarena_test`
const db = createDb("test");

let annaID = null;
let benID = null;
let showtimeID = null;
let seatA1ID = null;
let seatA2ID = null;
let movieID = null;
let auditoriumID = null;
const NOW = new Date("2026-11-28T09:00:00Z");

// Vor jedem Test: Ausgangslage von T-008 herstellen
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
        name: "Anna Kundin", admin: false,
        password_digest: "annaanna"
    });

    [benID] = await db("users").insert({
        email_address: "ben@example.com", 
        name: "Ben Kunde",
        admin: false,
        password_digest: "benbenben"
    });

    [movieID] = await db("movies").insert({
        title: "Blade Runner 2099",
        description: "In den neonhellen Megastädten des Jahres 2099 muss ein neuer Blade Runner die " + "verschwimmende Grenze zwischen Mensch und Maschine ergründen, während ein " + "abtrünniges KI-Kollektiv die Zivilisation bedroht.",
        duration_minutes: 142
    });

    [auditoriumID] = await db("auditoria").insert({
        name: "Saal 2 – Studio",
        total_seats: 2
    });

    [seatA1ID] = await db("seats").insert({
        auditorium_id: auditoriumID,
        row: "A",
        number: 1
    });
    [seatA2ID] = await db("seats").insert({
        auditorium_id: auditoriumID,
        row: "A",
        number: 2
    });

    [showtimeID] = await db("showtimes").insert({
        movie_id: movieID,
        auditorium_id: auditoriumID,
        start_time: new Date("2027-01-31T18:00:00Z"),
        price: 15
    });

    await db("bookings").insert({
        user_id: benID,
        showtime_id: showtimeID,
        seat_id: seatA2ID,
        qr_code_token: randomUUID(),
        total_price: 15
    });

    await db("seat_holds").insert({
        user_id: annaID,
        showtime_id: showtimeID,
        seat_id: seatA1ID,
        expires_at: new Date(NOW.getTime() + 5*60*1000)
    });
});

// `afterAll()` läuft einmal, nachdem alle Tests der Datei fertig sind.
afterAll(async () => {
    await db.destroy(); // schliesst DB-Verbindung
});

describe("T-008 Atomicity", () => {
    it("erreicht die Test-Datenbank", async () => {
        const [rows] = await db.raw("SELECT 1 AS ok"); // db.raw -> KEINE Knex-Abfrage; schreibe SQL-Abfrage selbst. "SELECT 1 AS ok" -> DB gibt einfach 1 zurück und nennt Spalte 'ok'
        expect(rows[0].ok).toBe(1); // rows[0].ok = "Wert in der Spalte "ok" (und das ist 1)
    });
    it("rollt A1 zurück, wenn A2 schon gebucht ist", async () => {
        // Ausführen: Anna bucht A1 une A2 in einem Aufruf
        const error = await createBookings({
            db,
            now: NOW,
            user: { id: annaID },
            showtimeId: showtimeID,
            seatIds: [seatA1ID, seatA2ID]
        }).catch((caught) => caught); // fängt den Fehler und speichert ihn in "error"

        // Prüfe: Aufruf erwarteter Fehler, weil A2 schon gebucht ist
        expect(error).toBeInstanceOf(RecordInvalid);
        expect(error.errors.on("seat_id")).toEqual(["ist für diese Vorstellung bereits gebucht"]);
        console.log("Fehler:", error.name, "–", error.message);

        // Prüfe: Nur Bens A2 in Tabelle bookings -> erfolgreiches Rollback
        const bookings = await db("bookings").where({ showtime_id: showtimeID });
        expect(bookings).toHaveLength(1);
        expect(bookings[0].seat_id).toBe(seatA2ID);
        expect(bookings[0].user_id).toBe(benID);

        // Prüfe: Annas Reservierung auf A1 besteht noch
        const holds = await db("seat_holds").where({ showtime_id: showtimeID,  seat_id: seatA1ID });
        expect(holds).toHaveLength(1);
        expect(holds[0].user_id).toBe(annaID);
    });
});