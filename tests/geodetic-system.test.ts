import { describe, expect, it } from "vitest";

import { Ellipsoid, GeodeticSystem } from "../src";

function applyMatrix(matrix: Float64Array, point: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    return {
        x: matrix[0]! * point.x + matrix[4]! * point.y + matrix[8]! * point.z + matrix[12]!,
        y: matrix[1]! * point.x + matrix[5]! * point.y + matrix[9]! * point.z + matrix[13]!,
        z: matrix[2]! * point.x + matrix[6]! * point.y + matrix[10]! * point.z + matrix[14]!,
    };
}

describe("GeodeticSystem", () => {
    it("converts canonical WGS84 positions to ECEF", () => {
        const system = GeodeticSystem.WGS84;
        expect(system.geodeticDegreesToEcef(0, 0, 0)).toEqual({ x: Ellipsoid.WGS84.semiMajorAxis, y: 0, z: 0 });

        const northPole = system.geodeticDegreesToEcef(90, 0, 0);
        expect(northPole.x).toBeCloseTo(0, 8);
        expect(northPole.y).toBeCloseTo(0, 8);
        expect(northPole.z).toBeCloseTo(Ellipsoid.WGS84.semiMinorAxis, 8);
    });

    it("round trips degrees through ECEF at ground, altitude and below the ellipsoid", () => {
        const system = GeodeticSystem.WGS84;
        for (const coordinate of [
            { latitude: 48.8566, longitude: 2.3522, height: 35 },
            { latitude: -33.8688, longitude: 151.2093, height: 1200 },
            { latitude: 82.5, longitude: -135, height: 400000 },
            { latitude: -20, longitude: 179.9, height: -850 },
        ]) {
            const ecef = system.geodeticDegreesToEcef(coordinate.latitude, coordinate.longitude, coordinate.height);
            const roundTrip = system.ecefToGeodeticDegrees(ecef);
            expect(roundTrip.latitude).toBeCloseTo(coordinate.latitude, 9);
            expect(roundTrip.longitude).toBeCloseTo(coordinate.longitude, 9);
            expect(roundTrip.height).toBeCloseTo(coordinate.height, 5);
        }
    });

    it("handles both poles and rejects the undefined ellipsoid centre", () => {
        const system = GeodeticSystem.WGS84;
        expect(system.ecefToGeodeticDegrees({ x: 0, y: 0, z: Ellipsoid.WGS84.semiMinorAxis })).toEqual({
            latitude: 90,
            longitude: 0,
            height: 0,
        });
        expect(system.ecefToGeodeticDegrees({ x: 0, y: 0, z: -Ellipsoid.WGS84.semiMinorAxis })).toEqual({
            latitude: -90,
            longitude: 0,
            height: 0,
        });
        expect(() => system.ecefToGeodeticRadians({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
    });

    it("supports planetary ellipsoids without Earth constants", () => {
        const mars = Ellipsoid.fromAxes("Mars", 3396190, 3376200);
        const system = new GeodeticSystem(mars);
        const equator = system.geodeticDegreesToEcef(0, 90, 0);
        expect(equator.x).toBeCloseTo(0, 8);
        expect(equator.y).toBeCloseTo(mars.semiMajorAxis, 8);
        expect(equator.z).toBe(0);
    });
});

describe("GeodeticSystem closed-form ECEF to geodetic conversion", () => {
    const bodies = [
        Ellipsoid.WGS84,
        Ellipsoid.fromAxes("Mars 2000", 3396190, 3376200),
        Ellipsoid.fromAxes("Flattened", 6378137, 6378137 * 0.9),
        Ellipsoid.sphere("Moon", 1737400),
    ];

    /** Deterministic pseudo-random numbers in `[0, 1)`. */
    function createRandom(seed: number): () => number {
        let state = seed;
        return () => {
            state = (state * 1664525 + 1013904223) >>> 0;
            return state / 4294967296;
        };
    }

    /** Height tolerance in metres: the rounding of an ECEF coordinate of that size, with a margin. */
    function heightTolerance(ellipsoid: Ellipsoid, height: number): number {
        return 1e-14 * (ellipsoid.semiMajorAxis + Math.abs(height));
    }

    it("round trips from deep below the surface to the distance of the Sun", () => {
        for (const ellipsoid of bodies) {
            const system = new GeodeticSystem(ellipsoid);
            const random = createRandom(7);
            const deepest = ellipsoid.semiMinorAxis > 3e6 ? -2e6 : -1e6;
            for (const height of [deepest, -5000, 0, 8848, 1e5, 4e5, 3.6e7, 3.84e8, 1.5e11]) {
                for (let sample = 0; sample < 200; sample++) {
                    const latitude = Math.asin(2 * random() - 1);
                    const longitude = (random() - 0.5) * 2 * Math.PI;
                    const roundTrip = system.ecefToGeodeticRadians(system.geodeticRadiansToEcef(latitude, longitude, height));
                    expect(Math.abs(roundTrip.latitude - latitude)).toBeLessThan(2e-15);
                    expect(Math.abs(roundTrip.longitude - longitude)).toBeLessThan(2e-15);
                    expect(Math.abs(roundTrip.height - height)).toBeLessThan(heightTolerance(ellipsoid, height));
                }
            }
        }
    });

    it("stays accurate next to the polar axis", () => {
        for (const ellipsoid of bodies) {
            const system = new GeodeticSystem(ellipsoid);
            const pole = ellipsoid.semiMinorAxis;
            // One millimetre from the axis, 10 km above a pole: the height differs from 10 km by less than a picometre.
            for (const position of [
                { x: 1e-3, y: 0, z: pole + 1e4 },
                { x: 0, y: -1e-3, z: -(pole + 1e4) },
            ]) {
                const geodetic = system.ecefToGeodeticRadians(position);
                expect(Math.abs(geodetic.height - 1e4)).toBeLessThan(1e-7);
                expect(Math.abs(geodetic.latitude)).toBeGreaterThan(Math.PI / 2 - 1e-9);
                expect(Math.abs(geodetic.latitude)).toBeLessThan(Math.PI / 2);
            }
        }
    });

    it("handles the polar axis and the equatorial plane themselves", () => {
        for (const ellipsoid of bodies) {
            const system = new GeodeticSystem(ellipsoid);
            for (const height of [-1e5, -1, 0, 1, 8848, 4e5, 3.6e7]) {
                for (const side of [1, -1]) {
                    const onAxis = system.ecefToGeodeticRadians({ x: 0, y: 0, z: side * (ellipsoid.semiMinorAxis + height) });
                    expect(onAxis.latitude).toBe((side * Math.PI) / 2);
                    expect(onAxis.longitude).toBe(0);
                    expect(Math.abs(onAxis.height - height)).toBeLessThan(heightTolerance(ellipsoid, height));
                }
                const inPlane = system.ecefToGeodeticRadians({ x: 0, y: -(ellipsoid.semiMajorAxis + height), z: 0 });
                expect(inPlane.latitude).toBe(0);
                expect(inPlane.longitude).toBe(-Math.PI / 2);
                expect(Math.abs(inPlane.height - height)).toBeLessThan(heightTolerance(ellipsoid, height));
            }
        }
    });

    it("returns the longitude of atan2, in the interval [-PI, PI]", () => {
        const system = GeodeticSystem.WGS84;
        const a = Ellipsoid.WGS84.semiMajorAxis;
        for (const [x, y] of [
            [a, 0],
            [0, a],
            [-a, 0],
            [-a, -0],
            [0, -a],
            [0.3 * a, -0.9 * a],
        ] as const) {
            expect(system.ecefToGeodeticRadians({ x, y, z: 1000 }).longitude).toBe(Math.atan2(y, x));
        }
        expect(system.ecefToGeodeticDegrees({ x: -a, y: 0, z: 0 }).longitude).toBe(180);
        expect(system.ecefToGeodeticDegrees({ x: -a, y: -0, z: 0 }).longitude).toBe(-180);
    });

    it("refuses the centre and the equatorial disc where the latitude is not unique, and leaves the target untouched", () => {
        const system = GeodeticSystem.WGS84;
        // Radius of the disc of the equatorial plane where one point of each hemisphere is equally close: e^2 a, about 42.7 km.
        const disc = Ellipsoid.WGS84.squaredEccentricity * Ellipsoid.WGS84.semiMajorAxis;
        const target = { latitude: 1, longitude: 2, height: 3 };
        for (const position of [
            { x: 0, y: 0, z: 0 },
            { x: 1000, y: 0, z: 0 },
            { x: 0, y: -30000, z: -0 },
            { x: 0.999 * disc, y: 0, z: 0 },
            { x: Number.NaN, y: 0, z: 0 },
        ]) {
            expect(() => system.ecefToGeodeticRadians(position, target)).toThrow(RangeError);
        }
        expect(target).toEqual({ latitude: 1, longitude: 2, height: 3 });
    });

    it("refuses only the centre of a sphere", () => {
        const system = new GeodeticSystem(Ellipsoid.sphere("Moon", 1737400));
        expect(() => system.ecefToGeodeticRadians({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
        expect(system.ecefToGeodeticRadians({ x: 0, y: 1, z: 0 })).toEqual({ latitude: 0, longitude: Math.PI / 2, height: -1737399 });
        expect(system.ecefToGeodeticRadians({ x: 0, y: 0, z: 1 })).toEqual({ latitude: Math.PI / 2, longitude: 0, height: -1737399 });
    });

    it("writes into a caller-supplied target", () => {
        const system = GeodeticSystem.WGS84;
        const target = { latitude: 0, longitude: 0, height: 0 };
        const ecef = system.geodeticDegreesToEcef(48.8566, 2.3522, 35);
        expect(system.ecefToGeodeticDegrees(ecef, target)).toBe(target);
        expect(target.latitude).toBeCloseTo(48.8566, 12);
        expect(target.longitude).toBeCloseTo(2.3522, 12);
        expect(target.height).toBeCloseTo(35, 7);
    });
});

describe("GeodeticSystem ECEF to geodetic conversion where the closed form gives no answer", () => {
    const laboratory = Ellipsoid.fromAxes("Axis ratio 0.784", 6378137, 5000000);
    const half = Ellipsoid.fromAxes("Axis ratio 0.5", 6378137, 6378137 * 0.5);
    const fifth = Ellipsoid.fromAxes("Axis ratio 0.2", 6378137, 6378137 * 0.2);

    /** True where the closed form of SpaceXR Core gives no answer: its test `H < _hmin`, on the constants of the ellipsoid. */
    function takesFallback(ellipsoid: Ellipsoid, position: { x: number; y: number; z: number }): boolean {
        const m = (position.x * position.x + position.y * position.y) * ellipsoid._invaa;
        const n = position.z * position.z * ellipsoid._p1meedaa;
        const p = Ellipsoid.inv6 * (m + n - ellipsoid._ll4);
        return 2 * p * p * p + m * n * ellipsoid._ll < ellipsoid._hmin;
    }

    /** Distance in metres between a position and the forward conversion of its geodetic coordinates. */
    function roundTripDistance(system: GeodeticSystem, position: { x: number; y: number; z: number }): number {
        const geodetic = system.ecefToGeodeticRadians(position);
        const back = system.geodeticRadiansToEcef(geodetic.latitude, geodetic.longitude, geodetic.height);
        return Math.hypot(back.x - position.x, back.y - position.y, back.z - position.z);
    }

    it("matches values computed with 80 significant digits", () => {
        // Latitude in radians and height in metres of the closest point of the ellipsoid, from an independent
        // computation with 80 significant digits, rounded to the nearest double.
        const cases: [Ellipsoid, number, number, number, number, number][] = [
            [Ellipsoid.WGS84, 20000, -20000, 20000, 1.1207877012866145, -6330492.079302185],
            [Ellipsoid.WGS84, 30000, 0, 1e-9, 0.7934103758639514, -6346239.741471598],
            [Ellipsoid.WGS84, 1, 2, 3, 1.5707441362496515, -6356749.314186829],
            [laboratory, 300000, 400000, 5100000, 1.5100936046425686, 115171.70617141345],
            [laboratory, 1000000, 0, 4900000, 1.4463947475364183, -37869.7915893066],
            [half, 6000000, 0, 1000000, 0.5970743005926321, -46898.11843337724],
            [half, 3000000, -4000000, 2500000, 1.0557631928051483, 446543.54086534237],
        ];
        for (const [ellipsoid, x, y, z, latitude, height] of cases) {
            const position = { x, y, z };
            expect(takesFallback(ellipsoid, position)).toBe(true);
            const geodetic = new GeodeticSystem(ellipsoid).ecefToGeodeticRadians(position);
            expect(Math.abs(geodetic.latitude - latitude)).toBeLessThan(1e-14);
            expect(geodetic.longitude).toBe(Math.atan2(y, x));
            expect(Math.abs(geodetic.height - height)).toBeLessThan(1e-7);
        }
    });

    it("serves the poles of strongly flattened ellipsoids, on the ground and above", () => {
        for (const ellipsoid of [laboratory, half, fifth]) {
            const system = new GeodeticSystem(ellipsoid);
            for (const height of [0, 1, 1000, 1e5, 1e6]) {
                for (const side of [1, -1]) {
                    const pole = { x: 0, y: 0, z: side * (ellipsoid.semiMinorAxis + height) };
                    expect(takesFallback(ellipsoid, pole)).toBe(true);
                    const onAxis = system.ecefToGeodeticRadians(pole);
                    expect(onAxis.latitude).toBe((side * Math.PI) / 2);
                    expect(onAxis.longitude).toBe(0);
                    expect(Math.abs(onAxis.height - height)).toBeLessThan(1e-8);

                    for (const latitude of [(side * Math.PI) / 2, side * 1.5, side * 1.45]) {
                        const roundTrip = system.ecefToGeodeticRadians(system.geodeticRadiansToEcef(latitude, 0.4, height));
                        expect(Math.abs(roundTrip.latitude - latitude)).toBeLessThan(2e-15);
                        expect(Math.abs(roundTrip.height - height)).toBeLessThan(1e-7);
                    }
                }
            }
        }
    });

    it("round trips at any latitude on strongly flattened ellipsoids, from the ground to orbital altitudes", () => {
        for (const ellipsoid of [laboratory, half, fifth]) {
            const system = new GeodeticSystem(ellipsoid);
            let state = 11;
            const random = (): number => {
                state = (state * 1664525 + 1013904223) >>> 0;
                return state / 4294967296;
            };
            for (const height of [0, 8848, 1e5, 4e5, 3.6e7]) {
                for (let sample = 0; sample < 200; sample++) {
                    const latitude = Math.asin(2 * random() - 1);
                    const longitude = (random() - 0.5) * 2 * Math.PI;
                    const roundTrip = system.ecefToGeodeticRadians(system.geodeticRadiansToEcef(latitude, longitude, height));
                    // The meridian of a strongly flattened ellipsoid curves sharply at the equator: the latitude is
                    // more sensitive there to the rounding of the ECEF coordinates.
                    expect(Math.abs(roundTrip.latitude - latitude)).toBeLessThan(1e-13);
                    expect(Math.abs(roundTrip.longitude - longitude)).toBeLessThan(2e-15);
                    expect(Math.abs(roundTrip.height - height)).toBeLessThan(1e-14 * (ellipsoid.semiMajorAxis + height));
                }
            }
        }
    });

    it("continues the closed form across the edge of its zone", () => {
        for (const ellipsoid of [Ellipsoid.WGS84, Ellipsoid.fromAxes("Mars 2000", 3396190, 3376200), laboratory]) {
            const system = new GeodeticSystem(ellipsoid);
            for (const [cosine, sine] of [
                [0.6, 0.8],
                [0.999, Math.sqrt(1 - 0.999 * 0.999)],
                [0, 1],
                [1, 0],
            ] as const) {
                // Bisection on the distance to the centre, along one direction of the meridian plane, for the edge of the zone.
                let inside = 0.001 * ellipsoid.semiMajorAxis;
                let outside = 4 * ellipsoid.semiMajorAxis;
                expect(takesFallback(ellipsoid, { x: inside * cosine, y: 0, z: inside * sine })).toBe(true);
                expect(takesFallback(ellipsoid, { x: outside * cosine, y: 0, z: outside * sine })).toBe(false);
                for (let step = 0; step < 60; step++) {
                    const middle = 0.5 * (inside + outside);
                    if (takesFallback(ellipsoid, { x: middle * cosine, y: 0, z: middle * sine })) inside = middle;
                    else outside = middle;
                }
                const below = system.ecefToGeodeticRadians({ x: inside * cosine, y: 0, z: inside * sine });
                const above = system.ecefToGeodeticRadians({ x: outside * cosine, y: 0, z: outside * sine });
                expect(Math.abs(above.height - below.height)).toBeLessThan(1e-7);
                expect(Math.abs(above.latitude - below.latitude)).toBeLessThan(1e-13);
                expect(roundTripDistance(system, { x: inside * cosine, y: 0, z: inside * sine })).toBeLessThan(1e-7);
                expect(roundTripDistance(system, { x: outside * cosine, y: 0, z: outside * sine })).toBeLessThan(1e-7);
            }
        }
    });

    it("answers around the equatorial disc where the latitude is not unique", () => {
        for (const ellipsoid of [Ellipsoid.WGS84, laboratory]) {
            const system = new GeodeticSystem(ellipsoid);
            const a = ellipsoid.semiMajorAxis;
            const disc = ellipsoid.squaredEccentricity * a;

            // In the equatorial plane, beyond the disc: the closest point is the equator.
            const inPlane = system.ecefToGeodeticRadians({ x: 0, y: 1.5 * disc, z: 0 });
            expect(takesFallback(ellipsoid, { x: 0, y: 1.5 * disc, z: 0 })).toBe(true);
            expect(inPlane).toEqual({ latitude: 0, longitude: Math.PI / 2, height: 1.5 * disc - a });

            // Just above and just below the disc: one answer in each hemisphere, mirror images of each other.
            for (const distance of [100, 1e-6, 1e-300]) {
                const north = system.ecefToGeodeticRadians({ x: 0.5 * disc, y: 0, z: distance });
                const south = system.ecefToGeodeticRadians({ x: 0.5 * disc, y: 0, z: -distance });
                expect(north.latitude).toBeGreaterThan(0.1);
                expect(south.latitude).toBe(-north.latitude);
                expect(south.height).toBe(north.height);
                expect(roundTripDistance(system, { x: 0.5 * disc, y: 0, z: distance })).toBeLessThan(1e-7);
            }

            // Next to the edge of the disc, where the loop takes the most iterations.
            for (const offset of [-1e-9, -1e-15, 0, 1e-15, 1e-9]) {
                for (const distance of [1e-12, 1e-3, 1]) {
                    const position = { x: disc * (1 + offset), y: 0, z: distance };
                    const geodetic = system.ecefToGeodeticRadians(position);
                    expect(geodetic.latitude).toBeGreaterThan(0);
                    expect(geodetic.height).toBeLessThan(0);
                    expect(roundTripDistance(system, position)).toBeLessThan(1e-7);
                }
            }
        }
    });

    it("writes into a caller-supplied target", () => {
        const system = GeodeticSystem.WGS84;
        const target = { latitude: 0, longitude: 0, height: 0 };
        const position = { x: 0, y: 0, z: 50000 };
        expect(takesFallback(Ellipsoid.WGS84, position)).toBe(true);
        expect(system.ecefToGeodeticDegrees(position, target)).toBe(target);
        expect(target).toEqual({ latitude: 90, longitude: 0, height: 50000 - Ellipsoid.WGS84.semiMinorAxis });
    });
});

describe("LocalTangentPlane", () => {
    it("uses conventional ENU and NED axes at latitude and longitude zero", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(0, 0, 0);
        const basis = frame.basis;
        expect(basis.east.x).toBeCloseTo(0, 15);
        expect(basis.east.y).toBe(1);
        expect(basis.east.z).toBe(0);
        expect(basis.north.x).toBeCloseTo(0, 15);
        expect(basis.north.y).toBeCloseTo(0, 15);
        expect(basis.north.z).toBe(1);
        expect(basis.up.x).toBe(1);
        expect(basis.up.y).toBeCloseTo(0, 15);
        expect(basis.up.z).toBeCloseTo(0, 15);
        const ecef = frame.enuToEcef({ x: 10, y: 20, z: 30 });
        expect(ecef).toEqual({ x: Ellipsoid.WGS84.semiMajorAxis + 30, y: 10, z: 20 });
        expect(frame.ecefToEnu(ecef)).toEqual({ x: 10, y: 20, z: 30 });
        expect(frame.ecefToNed(ecef)).toEqual({ x: 20, y: 10, z: -30 });
        expect(frame.nedToEcef({ x: 20, y: 10, z: -30 })).toEqual(ecef);
    });

    it("publishes column-major ENU and NED matrices equivalent to direct conversion", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(45, 3, 100);
        const enu = { x: 500, y: -300, z: 80 };
        const ned = { x: enu.y, y: enu.x, z: -enu.z };
        const ecef = frame.enuToEcef(enu);

        const matrixLocal = applyMatrix(frame.ecefToEnuMatrix, ecef);
        expect(matrixLocal.x).toBeCloseTo(enu.x, 8);
        expect(matrixLocal.y).toBeCloseTo(enu.y, 8);
        expect(matrixLocal.z).toBeCloseTo(enu.z, 8);

        const matrixEcef = applyMatrix(frame.enuToEcefMatrix, enu);
        expect(matrixEcef.x).toBeCloseTo(ecef.x, 8);
        expect(matrixEcef.y).toBeCloseTo(ecef.y, 8);
        expect(matrixEcef.z).toBeCloseTo(ecef.z, 8);

        const matrixNed = applyMatrix(frame.ecefToNedMatrix, ecef);
        expect(matrixNed.x).toBeCloseTo(ned.x, 8);
        expect(matrixNed.y).toBeCloseTo(ned.y, 8);
        expect(matrixNed.z).toBeCloseTo(ned.z, 8);

        const matrixEcefFromNed = applyMatrix(frame.nedToEcefMatrix, ned);
        expect(matrixEcefFromNed.x).toBeCloseTo(ecef.x, 8);
        expect(matrixEcefFromNed.y).toBeCloseTo(ecef.y, 8);
        expect(matrixEcefFromNed.z).toBeCloseTo(ecef.z, 8);
    });

    it("returns defensive copies of its tangent basis and matrices", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(10, 20, 30);
        const basis = frame.basis;
        const matrix = frame.ecefToNedMatrix;
        basis.up.x = 999;
        matrix[0] = 999;

        expect(frame.basis.up.x).not.toBe(999);
        expect(frame.ecefToNedMatrix[0]).not.toBe(999);
    });

    it("round trips geodetic coordinates through a local frame", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(48.8566, 2.3522, 35);
        const local = frame.geodeticDegreesToEnu(48.857, 2.353, 70);
        const geodetic = frame.enuToGeodeticDegrees(local);
        expect(geodetic.latitude).toBeCloseTo(48.857, 9);
        expect(geodetic.longitude).toBeCloseTo(2.353, 9);
        expect(geodetic.height).toBeCloseTo(70, 5);
    });

    it("finds the point of the vertical line of the origin at a height, from a site to a country", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(52, -72, 300);
        for (const distance of [0, 2000, 20000, 100000, 700000]) {
            for (const bearing of [0, 1.1, 2.6, 4.4]) {
                for (const height of [300, 0, 1500]) {
                    const east = distance * Math.sin(bearing);
                    const north = distance * Math.cos(bearing);
                    const geodetic = frame.enuPlaneToGeodeticDegrees(east, north, height);
                    expect(geodetic.height).toBe(height);
                    // Projecting that point back onto the plane gives the same east and north.
                    const local = frame.geodeticDegreesToEnu(geodetic.latitude, geodetic.longitude, height);
                    expect(Math.abs(local.x - east)).toBeLessThan(1e-6);
                    expect(Math.abs(local.y - north)).toBeLessThan(1e-6);
                }
            }
        }
        // The surface falls below the plane: about 38 km at 700 km.
        const far = frame.enuPlaneToGeodeticDegrees(0, 700000, 300);
        const fall = frame.geodeticDegreesToEnu(far.latitude, far.longitude, 300).z;
        expect(fall).toBeLessThan(-38000);
        expect(fall).toBeGreaterThan(-39000);
    });

    it("returns the vertical line point in radians into a caller-supplied target", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(45, 3, 0);
        const target = { latitude: 0, longitude: 0, height: 0 };
        expect(frame.enuPlaneToGeodeticRadians(1000, -2000, 50, target)).toBe(target);
        const degrees = frame.enuPlaneToGeodeticDegrees(1000, -2000, 50);
        expect(target.latitude).toBeCloseTo((degrees.latitude * Math.PI) / 180, 14);
        expect(target.longitude).toBeCloseTo((degrees.longitude * Math.PI) / 180, 14);
    });

    it("refuses invalid inputs and points the vertical line of the origin cannot reach", () => {
        const frame = GeodeticSystem.WGS84.createLocalTangentPlaneDegrees(45, 3, 0);
        expect(() => frame.enuPlaneToGeodeticDegrees(Number.NaN, 0)).toThrow(RangeError);
        expect(() => frame.enuPlaneToGeodeticDegrees(0, 0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
        expect(() => frame.enuPlaneToGeodeticDegrees(9000000, 0)).toThrow(RangeError);
    });
});
