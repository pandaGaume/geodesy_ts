import { describe, expect, it } from "vitest";

import { Ellipsoid, GeodeticSystem } from "../src";

describe("Ellipsoid scaled space", () => {
    const mars = Ellipsoid.fromAxes("Mars 2000", 3396190, 3376200);

    it("maps the ellipsoid surface to the unit sphere", () => {
        for (const ellipsoid of [Ellipsoid.WGS84, mars]) {
            const system = new GeodeticSystem(ellipsoid);
            for (const latitudeDegrees of [-90, -45, 0, 30, 60, 90]) {
                const surface = system.geodeticDegreesToEcef(latitudeDegrees, 25, 0);
                const scaled = ellipsoid.toScaledSpace(surface);
                expect(Math.hypot(scaled.x, scaled.y, scaled.z)).toBeCloseTo(1, 14);

                const above = ellipsoid.toScaledSpace(system.geodeticDegreesToEcef(latitudeDegrees, 25, 1000));
                const below = ellipsoid.toScaledSpace(system.geodeticDegreesToEcef(latitudeDegrees, 25, -1000));
                expect(Math.hypot(above.x, above.y, above.z)).toBeGreaterThan(1);
                expect(Math.hypot(below.x, below.y, below.z)).toBeLessThan(1);
            }
        }
    });

    it("round-trips through scaled space and reuses a caller target", () => {
        const position = { x: 1234567.5, y: -2345678.25, z: 3456789.125 };
        const target = { x: 0, y: 0, z: 0 };

        expect(mars.toScaledSpace(position, target)).toBe(target);
        expect(target.x).toBeCloseTo(position.x / 3396190, 15);
        expect(target.y).toBeCloseTo(position.y / 3396190, 15);
        expect(target.z).toBeCloseTo(position.z / 3376200, 15);

        expect(mars.fromScaledSpace(target, target)).toBe(target);
        expect(target.x).toBeCloseTo(position.x, 8);
        expect(target.y).toBeCloseTo(position.y, 8);
        expect(target.z).toBeCloseTo(position.z, 8);
    });
});

describe("Ellipsoid line and ray intersection", () => {
    const earth = Ellipsoid.WGS84;
    const major = earth.semiMajorAxis;
    const minor = earth.semiMinorAxis;

    it("crosses a sphere at the expected distances", () => {
        const moon = Ellipsoid.sphere("Moon", 1737400);
        const hit = moon.intersectLine({ x: 2 * 1737400, y: 0, z: 0 }, { x: -1, y: 0, z: 0 });

        expect(hit?.near).toBeCloseTo(1737400, 6);
        expect(hit?.far).toBeCloseTo(3 * 1737400, 6);
    });

    it("uses the polar axis along Z and the equatorial axis along X and Y", () => {
        const polar = earth.intersectLine({ x: 0, y: 0, z: minor + 1000 }, { x: 0, y: 0, z: -1 });
        expect(polar?.near).toBeCloseTo(1000, 6);
        expect(polar?.far).toBeCloseTo(1000 + 2 * minor, 6);

        const equatorial = earth.intersectLine({ x: 0, y: -(major + 250), z: 0 }, { x: 0, y: 1, z: 0 });
        expect(equatorial?.near).toBeCloseTo(250, 6);
        expect(equatorial?.far).toBeCloseTo(250 + 2 * major, 6);
    });

    it("returns signed distances on both sides of an interior origin", () => {
        const hit = earth.intersectLine({ x: 1000, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });

        expect(hit?.near).toBeCloseTo(-(major + 1000), 6);
        expect(hit?.far).toBeCloseTo(major - 1000, 6);
    });

    it("expresses distances in multiples of the direction length", () => {
        const origin = { x: 3 * major, y: 0.2 * major, z: 0.1 * major };
        const unit = earth.intersectLine(origin, { x: -1, y: 0, z: 0 });
        const doubled = earth.intersectLine(origin, { x: -2, y: 0, z: 0 });

        expect(doubled?.near).toBeCloseTo((unit?.near ?? Number.NaN) / 2, 6);
        expect(doubled?.far).toBeCloseTo((unit?.far ?? Number.NaN) / 2, 6);
    });

    it("lands on the surface for arbitrary lines", () => {
        const flattened = Ellipsoid.fromAxes("Flattened", 6378137, 6378137 * 0.9);
        let seed = 2026;
        const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

        for (const ellipsoid of [earth, flattened]) {
            let hits = 0;
            for (let i = 0; i < 500; i++) {
                const origin = { x: (random() - 0.5) * 2.4e7, y: (random() - 0.5) * 2.4e7, z: (random() - 0.5) * 2.4e7 };
                const direction = { x: random() - 0.5, y: random() - 0.5, z: random() - 0.5 };
                const hit = ellipsoid.intersectLine(origin, direction);
                if (hit === undefined) continue;
                hits++;
                expect(hit.far).toBeGreaterThanOrEqual(hit.near);
                for (const distance of [hit.near, hit.far]) {
                    const scaled = ellipsoid.toScaledSpace({
                        x: origin.x + distance * direction.x,
                        y: origin.y + distance * direction.y,
                        z: origin.z + distance * direction.z,
                    });
                    expect(Math.hypot(scaled.x, scaled.y, scaled.z)).toBeCloseTo(1, 12);
                }
            }
            expect(hits).toBeGreaterThan(20);
        }
    });

    it("agrees with the geodetic height at the crossing points", () => {
        const system = new GeodeticSystem(earth);
        const origin = system.geodeticDegreesToEcef(45, 10, 400000);
        const target = system.geodeticDegreesToEcef(44, 12, 0);
        const direction = { x: target.x - origin.x, y: target.y - origin.y, z: target.z - origin.z };
        const hit = earth.intersectLine(origin, direction);

        expect(hit?.near).toBeCloseTo(1, 12);
        for (const distance of [hit?.near ?? Number.NaN, hit?.far ?? Number.NaN]) {
            const crossing = {
                x: origin.x + distance * direction.x,
                y: origin.y + distance * direction.y,
                z: origin.z + distance * direction.z,
            };
            expect(Math.abs(system.ecefToGeodeticRadians(crossing).height)).toBeLessThan(1e-6);
        }
    });

    it("reports a miss and a tangent line", () => {
        expect(earth.intersectLine({ x: 0, y: 0, z: minor + 1 }, { x: 1, y: 0, z: 0 })).toBeUndefined();

        const tangent = earth.intersectLine({ x: -5e6, y: 0, z: minor }, { x: 1, y: 0, z: 0 });
        expect(tangent?.near).toBeCloseTo(5e6, 6);
        expect(tangent?.far).toBeCloseTo(5e6, 6);
    });

    it("clips a half-line to the forward part inside the ellipsoid", () => {
        const outside = { x: major + 500, y: 0, z: 0 };

        const entering = earth.intersectRay(outside, { x: -1, y: 0, z: 0 });
        expect(entering?.near).toBeCloseTo(500, 6);
        expect(entering?.far).toBeCloseTo(500 + 2 * major, 6);

        expect(earth.intersectRay(outside, { x: 1, y: 0, z: 0 })).toBeUndefined();
        expect(earth.intersectRay(outside, { x: 0, y: 0, z: 1 })).toBeUndefined();

        const inside = earth.intersectRay({ x: 1000, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
        expect(inside?.near).toBe(0);
        expect(inside?.far).toBeCloseTo(major - 1000, 6);
    });

    it("clips exactly what the line intersection returns", () => {
        const flattened = Ellipsoid.fromAxes("Flattened", 6378137, 6378137 * 0.9);
        let seed = 7;
        const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
        let hits = 0;
        let misses = 0;

        for (const ellipsoid of [earth, flattened]) {
            for (let i = 0; i < 4000; i++) {
                // Origins from deep inside the ellipsoid to twice its size.
                const origin = { x: (random() - 0.5) * 2.6e7, y: (random() - 0.5) * 2.6e7, z: (random() - 0.5) * 2.6e7 };
                const direction = { x: random() - 0.5, y: random() - 0.5, z: random() - 0.5 };
                const line = ellipsoid.intersectLine(origin, direction);
                const ray = ellipsoid.intersectRay(origin, direction);
                if (line === undefined || line.far < 0) {
                    expect(ray).toBeUndefined();
                    misses++;
                    continue;
                }
                hits++;
                expect(ray?.near).toBe(Math.max(0, line.near));
                expect(ray?.far).toBe(line.far);
            }
        }
        expect(hits).toBeGreaterThan(500);
        expect(misses).toBeGreaterThan(500);
    });

    it("keeps its accuracy for an origin at the distance of the Sun", () => {
        const system = new GeodeticSystem(earth);
        const sun = { x: 1.2e11, y: -0.8e11, z: 0.4e11 };
        let seed = 3;
        const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

        for (let i = 0; i < 200; i++) {
            const aim = system.geodeticDegreesToEcef(random() * 180 - 90, random() * 360 - 180, 0);
            const length = Math.hypot(aim.x - sun.x, aim.y - sun.y, aim.z - sun.z);
            const direction = { x: (aim.x - sun.x) / length, y: (aim.y - sun.y) / length, z: (aim.z - sun.z) / length };
            const hit = earth.intersectRay(sun, direction);

            expect(hit).toBeDefined();
            for (const distance of [hit?.near ?? Number.NaN, hit?.far ?? Number.NaN]) {
                const crossing = {
                    x: sun.x + distance * direction.x,
                    y: sun.y + distance * direction.y,
                    z: sun.z + distance * direction.z,
                };
                // The textbook discriminant is off by about a metre here.
                expect(Math.abs(system.ecefToGeodeticRadians(crossing).height)).toBeLessThan(1e-2);
            }
        }
    });

    it("writes a caller target only on a hit", () => {
        const target = { near: -1, far: -1 };

        expect(earth.intersectLine({ x: 0, y: 0, z: minor + 1 }, { x: 1, y: 0, z: 0 }, target)).toBeUndefined();
        expect(target).toEqual({ near: -1, far: -1 });

        expect(earth.intersectRay({ x: major + 500, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, target)).toBeUndefined();
        expect(target).toEqual({ near: -1, far: -1 });

        expect(earth.intersectRay({ x: major + 500, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, target)).toBe(target);
        expect(target.near).toBeCloseTo(500, 6);
    });

    it("rejects a direction that is zero or not finite", () => {
        const origin = { x: major + 500, y: 0, z: 0 };

        expect(() => earth.intersectLine(origin, { x: 0, y: 0, z: 0 })).toThrow(RangeError);
        expect(() => earth.intersectRay(origin, { x: Number.NaN, y: 0, z: 0 })).toThrow(RangeError);
    });
});

describe("Ellipsoid", () => {
    it("derives the WGS84 axes and eccentricity from inverse flattening", () => {
        expect(Ellipsoid.WGS84.semiMajorAxis).toBe(6378137);
        expect(Ellipsoid.WGS84.semiMinorAxis).toBeCloseTo(6356752.314245179, 6);
        expect(Ellipsoid.WGS84.flattening).toBeCloseTo(1 / 298.257223563, 15);
        expect(Ellipsoid.WGS84.squaredEccentricity).toBeCloseTo(0.0066943799901413165, 15);
    });

    it("supports spherical and uniformly scaled reference surfaces", () => {
        const moon = Ellipsoid.sphere("Moon", 1737400);
        const miniature = moon.scaled(0.001, "Miniature Moon");

        expect(moon.inverseFlattening).toBe(Number.POSITIVE_INFINITY);
        expect(moon.eccentricity).toBe(0);
        expect(moon.radiusAtPosition(1, 0, 0)).toBe(1737400);
        expect(miniature.semiMajorAxis).toBeCloseTo(1737.4, 12);
        expect(miniature.semiMinorAxis).toBeCloseTo(1737.4, 12);
    });

    it("keeps the flattening and the inverse flattening given at construction", () => {
        expect(Ellipsoid.WGS84.inverseFlattening).toBe(298.257223563);
        expect(Ellipsoid.WGS84.flattening).toBe(1 / 298.257223563);

        const miniature = Ellipsoid.WGS84.scaled(0.001, "Miniature Earth");
        expect(miniature.inverseFlattening).toBe(298.257223563);
        expect(miniature.flattening).toBe(1 / 298.257223563);
        expect(Ellipsoid.WGS84.clone("Copy").inverseFlattening).toBe(298.257223563);

        const fromFlattening = Ellipsoid.fromSemiMajorAxisAndFlattening("From flattening", 6378137, 0.003);
        expect(fromFlattening.flattening).toBe(0.003);
        expect(fromFlattening.inverseFlattening).toBe(1 / 0.003);
        expect(fromFlattening.semiMinorAxis).toBe((1 - 0.003) * 6378137);

        const fromAxes = Ellipsoid.fromAxes("From axes", 3396190, 3376200);
        expect(fromAxes.flattening).toBe((3396190 - 3376200) / 3396190);
        expect(fromAxes.inverseFlattening).toBe(1 / fromAxes.flattening);

        for (const sphere of [
            Ellipsoid.sphere("Sphere", 10),
            Ellipsoid.fromAxes("Sphere", 10, 10),
            Ellipsoid.fromSemiMajorAxisAndFlattening("Sphere", 10, 0),
            Ellipsoid.fromSemiMajorAxisAndInverseFlattening("Sphere", 10, Number.POSITIVE_INFINITY),
        ]) {
            expect(sphere.semiMinorAxis).toBe(10);
            expect(sphere.flattening).toBe(0);
            expect(sphere.inverseFlattening).toBe(Number.POSITIVE_INFINITY);
            expect(sphere.eccentricity).toBe(0);
            expect(sphere.secondSquaredEccentricity).toBe(0);
        }
    });

    it("computes the constants of SpaceXR Core once, with its formulas", () => {
        expect(Ellipsoid.inv3).toBe(1 / 3);
        expect(Ellipsoid.inv6).toBe(1 / 6);
        expect(Ellipsoid.invcbrt2).toBe(1 / Math.pow(2, 1 / 3));
        expect(Ellipsoid.d2r).toBe(Math.PI / 180);
        expect(Ellipsoid.r2d).toBe(180 / Math.PI);

        for (const ellipsoid of [
            Ellipsoid.WGS84,
            Ellipsoid.fromAxes("Mars 2000", 3396190, 3376200),
            Ellipsoid.fromAxes("Flattened", 6378137, 6378137 * 0.9),
        ]) {
            const a = ellipsoid.semiMajorAxis;
            const b = ellipsoid.semiMinorAxis;
            const aa = a * a;
            const bb = b * b;
            const c = Math.sqrt(aa - bb);
            const ee = 1 - bb / aa;
            const e = Math.sqrt(ee);
            const l = ee / 2;

            expect(ellipsoid._name).toBe(ellipsoid.name);
            expect(ellipsoid._a).toBe(a);
            expect(ellipsoid._b).toBe(b);
            expect(ellipsoid._aa).toBe(aa);
            expect(ellipsoid._bb).toBe(bb);
            expect(ellipsoid._f).toBe(ellipsoid.flattening);
            expect(ellipsoid._p1mf).toBe(1 - ellipsoid.flattening);
            expect(ellipsoid._invf).toBe(ellipsoid.inverseFlattening);
            expect(ellipsoid._c).toBe(c);
            expect(ellipsoid._e).toBe(e);
            expect(ellipsoid._ee).toBe(ee);
            expect(ellipsoid._invaa).toBe(1 / aa);
            expect(ellipsoid._aadc).toBe(aa / c);
            expect(ellipsoid._bbdcc).toBe(bb / (c * c));
            expect(ellipsoid._l).toBe(l);
            expect(ellipsoid._p1mee).toBe(1 - ee);
            expect(ellipsoid._p1meedaa).toBe((1 - ee) / aa);
            expect(ellipsoid._hmin).toBe(Math.pow(e, 12) / 4);
            expect(ellipsoid._ll).toBe(l * l);
            expect(ellipsoid._ll4).toBe(l * l * 4);
            expect(ellipsoid._inva).toBe(1 / a);
            expect(ellipsoid._invb).toBe(1 / b);

            // The published getters read those constants.
            expect(ellipsoid.linearEccentricity).toBe(c);
            expect(ellipsoid.eccentricity).toBe(e);
            expect(ellipsoid.squaredEccentricity).toBe(ee);
            expect(ellipsoid.sqrEccentricity).toBe(ee);
            expect(ellipsoid.secondSquaredEccentricity).toBe((aa - bb) / bb);
            expect(ellipsoid.oneMinusSquaredEccentricity).toBe(1 - ee);
            expect(ellipsoid.oneMinusSqrEccentricity).toBe(1 - ee);
            expect(ellipsoid.semiLatusRectum).toBe((1 - ee) * a);
            expect(ellipsoid.maximumRadius).toBe(a);
            expect(ellipsoid.minimumRadius).toBe(b);
        }
    });

    it("computes ellipsoid curvature radii", () => {
        expect(Ellipsoid.WGS84.primeVerticalRadius(0)).toBe(Ellipsoid.WGS84.semiMajorAxis);
        expect(Ellipsoid.WGS84.meridionalRadius(0)).toBeCloseTo(6335439.3272928195, 6);
        expect(Ellipsoid.WGS84.radiusAtLatitude(Math.PI / 2)).toBeCloseTo(Ellipsoid.WGS84.semiMinorAxis, 6);
    });

    it("rejects inconsistent ellipsoid definitions", () => {
        expect(() => Ellipsoid.fromAxes("", 10, 9)).toThrow(RangeError);
        expect(() => Ellipsoid.fromAxes("invalid", 9, 10)).toThrow(RangeError);
        expect(() => Ellipsoid.fromSemiMajorAxisAndInverseFlattening("invalid", 10, 1)).toThrow(RangeError);
        expect(() => Ellipsoid.WGS84.radiusAtPosition(2, 0, 0)).toThrow(RangeError);
    });
});
