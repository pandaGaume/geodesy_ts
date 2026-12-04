import type { ICartesian3, IEllipsoidIntersection } from "./types";

/**
 * Immutable oblate ellipsoid of revolution.
 *
 * Axis lengths are expressed in metres. The semi-major axis lies in the
 * equatorial plane and the semi-minor axis follows the polar axis. Instances
 * validate their dimensions and compute every derived constant once, at
 * construction: reading one costs no arithmetic.
 *
 * The constants, their names and their formulas are those of the `Ellipsoid`
 * class of SpaceXR Core.
 */
export class Ellipsoid {
    /** WGS 84 reference ellipsoid used by EPSG:4978 and EPSG:4979. */
    public static readonly WGS84 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("WGS84", 6378137, 298.257223563);

    /** Geodetic Reference System 1980 ellipsoid. */
    public static readonly GRS80 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("GRS80", 6378137, 298.257222101);

    /** Geodetic Reference System 1967 ellipsoid. */
    public static readonly GRS67 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("GRS67", 6378160, 298.25);

    /** Australian National Spheroid. */
    public static readonly ANS = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("ANS", 6378160, 298.25);

    /** World Geodetic System 1972 ellipsoid. */
    public static readonly WGS72 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("WGS72", 6378135, 298.26);

    /** Clarke 1858 ellipsoid. */
    public static readonly Clarke1858 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("Clarke1858", 6378293.645, 294.26);

    /** Clarke 1880 ellipsoid. */
    public static readonly Clarke1880 = Ellipsoid.fromSemiMajorAxisAndInverseFlattening("Clarke1880", 6378249.145, 293.465);

    /** @internal */
    public static readonly inv3 = 1.0 / 3; // 1/3

    /** @internal */
    public static readonly inv6 = 1.0 / 6; // 1/6

    /** @internal */
    public static readonly invcbrt2 = 1.0 / Math.pow(2, Ellipsoid.inv3); // 1/(2^(1/3))

    /** @internal */
    public static readonly d2r = Math.PI / 180; // PI/180

    /** @internal */
    public static readonly r2d = 180.0 / Math.PI; // 180/PI

    /**
     * Build an Ellipsoid from the semi major axis measurement and the inverse flattening.
     *
     * `Infinity` represents a sphere.
     *
     * @param name - the name of the ellipsoid
     * @param semiMajor - the semi major value in metres, usually denoted a
     * @param inverseFlattening - the inverse of the ellipsoid flattening, or `Infinity` for a sphere
     * @returns the new Ellipsoid.
     */
    public static fromSemiMajorAxisAndInverseFlattening(name: string, semiMajor: number, inverseFlattening: number): Ellipsoid {
        if (inverseFlattening !== Number.POSITIVE_INFINITY && (!Number.isFinite(inverseFlattening) || inverseFlattening <= 1)) {
            throw new RangeError("Inverse flattening must be greater than one, or Infinity for a sphere.");
        }
        const f = 1.0 / inverseFlattening;
        const b = (1.0 - f) * semiMajor;

        return new Ellipsoid(name, semiMajor, b, f, inverseFlattening);
    }

    /**
     * Build an Ellipsoid from the semi major axis measurement and the flattening.
     *
     * @param name - the name of the ellipsoid
     * @param semiMajor - the semi major value in metres, usually denoted a
     * @param flattening - the ellipsoid flattening, in the interval `[0, 1)`
     * @returns the new Ellipsoid.
     */
    public static fromSemiMajorAxisAndFlattening(name: string, semiMajor: number, flattening: number): Ellipsoid {
        if (!Number.isFinite(flattening) || flattening < 0 || flattening >= 1) {
            throw new RangeError("Flattening must be a finite number in the interval [0, 1).");
        }
        const inverseF = 1.0 / flattening;
        const b = (1.0 - flattening) * semiMajor;

        return new Ellipsoid(name, semiMajor, b, flattening, inverseF);
    }

    /**
     * Build an Ellipsoid from its semi major and semi minor axes.
     *
     * @param name - the name of the ellipsoid
     * @param semiMajor - the semi major value in metres, usually denoted a
     * @param semiMinor - the semi minor value in metres, usually denoted b
     * @returns the new Ellipsoid.
     */
    public static fromAxes(name: string, semiMajor: number, semiMinor: number): Ellipsoid {
        const flattening = (semiMajor - semiMinor) / semiMajor;
        const inverseF = 1.0 / flattening;

        return new Ellipsoid(name, semiMajor, semiMinor, flattening, inverseF);
    }

    /**
     * Build a spherical reference surface.
     *
     * @param name - the name of the sphere
     * @param radius - the radius in metres
     * @returns the new Ellipsoid, with zero flattening.
     */
    public static sphere(name: string, radius: number): Ellipsoid {
        return new Ellipsoid(name, radius, radius, 0, Number.POSITIVE_INFINITY);
    }

    // Constants of SpaceXR Core, with their names and formulas. The constructor computes each of them once.
    // Lengths are in metres.

    /** @internal */
    public readonly _name: string; // identifier

    /** @internal */
    public readonly _a: number; // input

    /** @internal */
    public readonly _b: number; // a(1-f)

    /** @internal */
    public readonly _aa: number; // a^2

    /** @internal */
    public readonly _bb: number; // b^2

    /** @internal */
    public readonly _f: number; // 1/invf

    /** @internal */
    public readonly _p1mf: number; // 1-f

    /** @internal */
    public readonly _invf: number; // input

    /** @internal */
    public readonly _c: number; // (a^2 - b^2)^(1/2)

    /** @internal */
    public readonly _e: number; // (1 - (b^2/a^2))^(1/2)

    /** @internal */
    public readonly _ee: number; // e^2

    /** @internal */
    public readonly _invaa: number; // 1/(a^2)

    /** @internal */
    public readonly _aadc: number; // (a^2)/c

    /** @internal */
    public readonly _bbdcc: number; // (b^2)/(c^2)

    /** @internal */
    public readonly _l: number; // (e^2)/2

    /** @internal */
    public readonly _p1mee: number; // 1-(e^2)

    /** @internal */
    public readonly _p1meedaa: number; // (1-(e^2))/(a^2)

    /** @internal */
    public readonly _hmin: number; // (e^12)/4

    /** @internal */
    public readonly _ll4: number; // 4*(l^2) = e^4

    /** @internal */
    public readonly _ll: number; // l^2 = (e^4)/4

    // Additions of this package, absent from SpaceXR Core: the reciprocals of the axes, so that scaling a vector
    // costs no division, and the second eccentricity squared.

    /** @internal */
    public readonly _inva: number; // 1/a

    /** @internal */
    public readonly _invb: number; // 1/b

    /** @internal */
    public readonly _epep: number; // (a^2 - b^2)/(b^2)

    /**
     * Construct a new Ellipsoid.  This is private to ensure the values are
     * consistent (flattening = 1.0 / inverseFlattening).  Use the static
     * factories to create new instances.
     *
     * @param name - the name of the ellipsoid
     * @param semiMajor - the semi major axis in metres
     * @param semiMinor - the semi minor axis in metres
     * @param flattening - the flattening
     * @param inverseFlattening - the inverse of the flattening
     */
    private constructor(name: string, semiMajor: number, semiMinor: number, flattening: number, inverseFlattening: number) {
        if (name.trim().length === 0) throw new RangeError("Ellipsoid name must not be empty.");
        if (!Number.isFinite(semiMajor) || semiMajor <= 0) throw new RangeError("Semi-major axis must be a positive finite number.");
        if (!Number.isFinite(semiMinor) || semiMinor <= 0) throw new RangeError("Semi-minor axis must be a positive finite number.");
        if (semiMinor > semiMajor)
            throw new RangeError("An oblate ellipsoid requires the semi-minor axis to be no greater than the semi-major axis.");

        this._name = name;
        this._a = semiMajor;
        this._b = semiMinor;
        this._f = flattening;
        this._p1mf = 1.0 - this._f;
        this._invf = inverseFlattening;

        this._aa = this._a * this._a;
        this._bb = this._b * this._b;

        this._c = Math.sqrt(this._aa - this._bb);
        this._ee = 1 - this._bb / this._aa;
        this._e = Math.sqrt(this._ee);

        this._invaa = 1.0 / this._aa;
        this._aadc = this._aa / this._c;
        this._bbdcc = this._bb / (this._c * this._c);
        this._l = this._ee / 2;
        this._p1mee = 1 - this._ee;
        this._p1meedaa = this._p1mee / this._aa;
        this._hmin = Math.pow(this._e, 12) / 4;
        this._ll = this._l * this._l;
        this._ll4 = this._ll * 4;

        // Additions of this package, absent from SpaceXR Core.
        this._inva = 1.0 / this._a;
        this._invb = 1.0 / this._b;
        this._epep = (this._aa - this._bb) / this._bb;
    }

    /** Stable human-readable identifier. */
    public get name(): string {
        return this._name;
    }

    /**
     * Get semi major axis (meters).
     */
    public get semiMajorAxis(): number {
        return this._a;
    }

    /**
     * Get semi minor axis (meters).
     */
    public get semiMinorAxis(): number {
        return this._b;
    }

    /** Largest ellipsoid radius in metres. */
    public get maximumRadius(): number {
        return this._a;
    }

    /** Smallest ellipsoid radius in metres. */
    public get minimumRadius(): number {
        return this._b;
    }

    /**
     * Get flattening, as given at construction.
     */
    public get flattening(): number {
        return this._f;
    }

    /**
     * Get inverse flattening, as given at construction. `Infinity` for a sphere.
     */
    public get inverseFlattening(): number {
        return this._invf;
    }

    /**
     * Get linear eccentricity (meters).
     */
    public get linearEccentricity(): number {
        return this._c;
    }

    /**
     * Get eccentricity.
     */
    public get eccentricity(): number {
        return this._e;
    }

    /**
     * Get square of eccentricity.
     */
    public get sqrEccentricity(): number {
        return this._ee;
    }

    /** First eccentricity squared `e^2`. Same value as {@link sqrEccentricity}. */
    public get squaredEccentricity(): number {
        return this._ee;
    }

    /** Second eccentricity squared `e'^2`. */
    public get secondSquaredEccentricity(): number {
        return this._epep;
    }

    /**
     * Get precalulated value of 1 - sqrEccentricity.
     */
    public get oneMinusSqrEccentricity(): number {
        return this._p1mee;
    }

    /** Coefficient `1 - e^2`. Same value as {@link oneMinusSqrEccentricity}. */
    public get oneMinusSquaredEccentricity(): number {
        return this._p1mee;
    }

    /**
     * Get Semi-latus rectum (meters).
     */
    public get semiLatusRectum(): number {
        return this._p1mee * this._a;
    }

    /**
     * Returns the prime-vertical radius of curvature at a geodetic latitude.
     *
     * @param latitudeRadians - Geodetic latitude in radians.
     * @returns Prime-vertical radius in metres.
     */
    public primeVerticalRadius(latitudeRadians: number): number {
        const sine = Math.sin(latitudeRadians);
        return this._a / Math.sqrt(1 - this._ee * sine * sine);
    }

    /**
     * Returns the meridional radius of curvature at a geodetic latitude.
     *
     * @param latitudeRadians - Geodetic latitude in radians.
     * @returns Meridional radius in metres.
     */
    public meridionalRadius(latitudeRadians: number): number {
        const sine = Math.sin(latitudeRadians);
        const denominator = 1 - this._ee * sine * sine;
        return (this._a * this._p1mee) / Math.pow(denominator, 1.5);
    }

    /**
     * Returns the geocentric surface radius at a latitude.
     *
     * @param phiRad - Geocentric latitude in radians.
     * @returns Distance from the ellipsoid centre to its surface in metres.
     */
    public radiusAtLatitude(phiRad: number): number {
        const cos = Math.cos(phiRad);
        const sin = Math.sin(phiRad);
        return Math.sqrt(((this._aa * cos) ** 2 + (this._bb * sin) ** 2) / ((this._a * cos) ** 2 + (this._b * sin) ** 2));
    }

    /**
     * Intersects a normalized geocentric direction with the ellipsoid surface.
     * (x,y,z) MUST be a normalized vector.
     *
     * @param x - ECEF X component of a normalized direction.
     * @param y - ECEF Y component of a normalized direction.
     * @param z - ECEF Z component of a normalized direction.
     * @returns Distance from the centre to the surface in metres.
     */
    public radiusAtPosition(x: number, y: number, z: number): number {
        const norm = Math.hypot(x, y, z);
        if (Math.abs(norm - 1) > 1e-12) throw new RangeError("Direction passed to radiusAtPosition must be normalized.");
        // radius to ellipsoid surface along this direction
        const denom = (x * x + y * y) / this._aa + (z * z) / this._bb;
        return 1.0 / Math.sqrt(denom);
    }

    /**
     * Transforms an ECEF position or direction to the scaled space of the ellipsoid.
     *
     * The X and Y components are divided by the semi-major axis and the Z
     * component by the semi-minor axis. In scaled space the ellipsoid is the
     * unit sphere centred on the origin and straight lines stay straight. A
     * position has a norm of 1 on the surface, above 1 outside and below 1
     * inside. The transform does not approximate the body, but it is not a
     * rotation: it preserves neither lengths nor angles, and the norm of a
     * scaled position is not a height.
     *
     * Components are multiplied by reciprocals of the axes stored once. They
     * agree with a division within one unit in the last place.
     *
     * @param position - ECEF position or direction in metres.
     * @param target - Optional mutable output object, used to avoid an allocation. It may be `position` itself.
     * @returns The target populated with dimensionless scaled-space components.
     */
    public toScaledSpace(position: ICartesian3, target?: ICartesian3): ICartesian3 {
        const output = target ?? { x: 0, y: 0, z: 0 };
        output.x = position.x * this._inva;
        output.y = position.y * this._inva;
        output.z = position.z * this._invb;
        return output;
    }

    /**
     * Transforms a scaled-space position or direction back to ECEF.
     *
     * This is the inverse of {@link toScaledSpace}: the X and Y components are
     * multiplied by the semi-major axis and the Z component by the semi-minor
     * axis.
     *
     * @param position - Dimensionless scaled-space position or direction.
     * @param target - Optional mutable output object, used to avoid an allocation. It may be `position` itself.
     * @returns The target populated with ECEF metres.
     */
    public fromScaledSpace(position: ICartesian3, target?: ICartesian3): ICartesian3 {
        const output = target ?? { x: 0, y: 0, z: 0 };
        output.x = position.x * this._a;
        output.y = position.y * this._a;
        output.z = position.z * this._b;
        return output;
    }

    /**
     * Intersects an infinite straight line with the ellipsoid surface.
     *
     * The line is the set of points `origin + t * direction`. The method
     * returns the two values of `t` where the line crosses the surface, in
     * multiples of the direction length: metres when the direction is a unit
     * vector. A value is negative when the crossing lies behind the origin.
     * Both values are equal when the line is tangent to the ellipsoid.
     *
     * The result holds for the ellipsoid itself, without any sphere
     * approximation. The quadratic is solved in scaled space around the point
     * of the line closest to the centre. Unlike the textbook discriminant,
     * this form does not lose accuracy with the square of the distance to the
     * origin. On an Earth-sized ellipsoid the returned points lie within a few
     * tens of nanometres of the surface for an origin near the body, and
     * within a tenth of a millimetre for an origin at the distance of the Sun.
     *
     * The call costs one division and one square root, and allocates nothing
     * when a target is supplied.
     *
     * @param origin - Point of the line, ECEF metres.
     * @param direction - Direction of the line in ECEF axes. It does not need to be normalized, but it must be finite and non-zero.
     * @param target - Optional mutable output object, used to avoid an allocation. It is left untouched when the line misses.
     * @returns The target populated with the two signed distances, or `undefined` when the line misses the ellipsoid.
     */
    public intersectLine(origin: ICartesian3, direction: ICartesian3, target?: IEllipsoidIntersection): IEllipsoidIntersection | undefined {
        const inva = this._inva;
        const invb = this._invb;
        const originX = origin.x * inva;
        const originY = origin.y * inva;
        const originZ = origin.z * invb;
        const directionX = direction.x * inva;
        const directionY = direction.y * inva;
        const directionZ = direction.z * invb;
        const squaredDirection = directionX * directionX + directionY * directionY + directionZ * directionZ;
        if (!(squaredDirection > 0 && squaredDirection < Number.POSITIVE_INFINITY)) {
            throw new RangeError("Line direction must be a finite non-zero vector.");
        }
        const inverseSquaredDirection = 1 / squaredDirection;
        // Distance along the line to its point closest to the centre, in scaled space, then that point.
        const closest = -(originX * directionX + originY * directionY + originZ * directionZ) * inverseSquaredDirection;
        const closestX = originX + closest * directionX;
        const closestY = originY + closest * directionY;
        const closestZ = originZ + closest * directionZ;
        const clearance = 1 - (closestX * closestX + closestY * closestY + closestZ * closestZ);
        if (!(clearance >= 0)) return undefined;
        const halfChord = Math.sqrt(clearance * inverseSquaredDirection);
        const output = target ?? { near: 0, far: 0 };
        output.near = closest - halfChord;
        output.far = closest + halfChord;
        return output;
    }

    /**
     * Intersects a half-line with the solid ellipsoid.
     *
     * The half-line starts at `origin` and follows `direction`. The method
     * returns the part of it that lies inside the ellipsoid, as two distances
     * that are never negative, in multiples of the direction length: metres
     * when the direction is a unit vector. `near` is 0 when the origin is
     * inside the ellipsoid or on its surface.
     *
     * The distances are those of {@link intersectLine}, clipped to the
     * half-line. A half-line that starts outside the ellipsoid and moves away
     * from it is rejected first, without a division or a square root. An
     * origin on the surface that heads outward sits at the rounding limit: the
     * method then returns either `undefined` or an interval of zero length.
     *
     * @param origin - Start of the half-line, ECEF metres.
     * @param direction - Direction of the half-line in ECEF axes. It does not need to be normalized, but it must be finite and non-zero.
     * @param target - Optional mutable output object, used to avoid an allocation. It is left untouched when the half-line misses.
     * @returns The target populated with the entry and exit distances, or `undefined` when the half-line does not meet the ellipsoid.
     */
    public intersectRay(origin: ICartesian3, direction: ICartesian3, target?: IEllipsoidIntersection): IEllipsoidIntersection | undefined {
        const inva = this._inva;
        const invb = this._invb;
        const originX = origin.x * inva;
        const originY = origin.y * inva;
        const originZ = origin.z * invb;
        const directionX = direction.x * inva;
        const directionY = direction.y * inva;
        const directionZ = direction.z * invb;
        const squaredDirection = directionX * directionX + directionY * directionY + directionZ * directionZ;
        if (!(squaredDirection > 0 && squaredDirection < Number.POSITIVE_INFINITY)) {
            throw new RangeError("Ray direction must be a finite non-zero vector.");
        }
        const advance = originX * directionX + originY * directionY + originZ * directionZ;
        // Outside the ellipsoid and moving away from its centre: the scaled distance to the centre only grows.
        if (advance >= 0 && originX * originX + originY * originY + originZ * originZ > 1) return undefined;
        const inverseSquaredDirection = 1 / squaredDirection;
        const closest = -advance * inverseSquaredDirection;
        const closestX = originX + closest * directionX;
        const closestY = originY + closest * directionY;
        const closestZ = originZ + closest * directionZ;
        const clearance = 1 - (closestX * closestX + closestY * closestY + closestZ * closestZ);
        if (!(clearance >= 0)) return undefined;
        const halfChord = Math.sqrt(clearance * inverseSquaredDirection);
        const far = closest + halfChord;
        if (far < 0) return undefined;
        const output = target ?? { near: 0, far: 0 };
        output.near = Math.max(0, closest - halfChord);
        output.far = far;
        return output;
    }

    /**
     * Tests geometric equality independently from the ellipsoid name.
     *
     * @param other - Ellipsoid to compare.
     * @returns `true` when both axes are exactly equal.
     */
    public equals(other: Ellipsoid): boolean {
        return other._a === this._a && other._b === this._b;
    }

    /**
     * Creates a uniformly scaled ellipsoid.
     * This scale is very usefull when want to work with ECEF within the limitation
     * of dedicated platform floating point resolution.
     *
     * @param scale - Positive uniform scale applied to both axes.
     * @param name - Name assigned to the scaled instance.
     * @returns A new ellipsoid with unchanged flattening.
     */
    public scaled(scale: number, name = `${this.name} x ${scale}`): Ellipsoid {
        if (!Number.isFinite(scale) || scale <= 0) throw new RangeError("Ellipsoid scale must be a positive finite number.");
        return new Ellipsoid(name, this._a * scale, this._b * scale, this._f, this._invf);
    }

    /**
     * Clone this ellipsoid, providing an optional scale to do so.
     *
     * @param name - Name assigned to the cloned instance.
     * @param scale - Positive uniform scale applied to both axes.
     * @returns A new ellipsoid.
     */
    public clone(name: string, scale = 1.0): Ellipsoid {
        return this.scaled(scale, name);
    }
}
