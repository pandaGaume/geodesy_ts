[![npm](https://img.shields.io/npm/v/@spacexr/geodesy)](https://www.npmjs.com/package/@spacexr/geodesy)
[![CI](https://github.com/pandaGaume/geodesy_ts/actions/workflows/ci.yml/badge.svg)](https://github.com/pandaGaume/geodesy_ts/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

<p align="center">
  <img src="https://raw.githubusercontent.com/pandaGaume/geodesy_ts/main/assets/brand/geodesy-logo.png" alt="SpaceXR Geodesy" width="900">
</p>

# @spacexr/geodesy

Renderer-neutral TypeScript primitives for ellipsoids, geodetic coordinates, Earth-centred Earth-fixed coordinates and local tangent frames.

The package is extracted from the geodesy work originally developed in SpaceXR Core. It removes dependencies on Babylon.js, SpaceXR geometry classes, observables, tile metrics and application state. The result is a small reusable numerical foundation for 3D Tiles, terrain, mining models, globe navigation and planetary visualization.

## Design goals

- one immutable `Ellipsoid` as the source of every planetary dimension;
- one immutable `GeodeticSystem` for geodetic and ECEF conversions;
- explicit degree and radian APIs, without ambiguous boolean unit arguments;
- standard ECEF, ENU and NED axis conventions;
- optional output targets for allocation-free hot paths;
- no renderer, DOM, 3D Tiles or application dependency;
- JSDoc-compatible TSDoc on every public API;
- generated TypeDoc documentation;
- support for Earth and arbitrary oblate planetary bodies.

## Installation

```bash
npm install @spacexr/geodesy
```

The package is ESM and requires Node.js 20.11 or later when used directly in Node.js. Its runtime code has no external dependency.

## Coordinate conventions

| System   | X                       | Y                                     | Z                  | Angular unit                |
| -------- | ----------------------- | ------------------------------------- | ------------------ | --------------------------- |
| ECEF     | latitude 0, longitude 0 | latitude 0, longitude 90 degrees east | north pole         | none                        |
| ENU      | east                    | north                                 | up                 | none                        |
| NED      | north                   | east                                  | down               | none                        |
| Geodetic | longitude               | latitude                              | ellipsoidal height | explicit degrees or radians |

Cartesian values and ellipsoidal heights are expressed in metres. `GeodeticSystem` follows the EPSG:4978 ECEF orientation. Geographic values correspond to ellipsoidal longitude, geodetic latitude and ellipsoidal height as used by EPSG:4979, with an explicit API method defining whether angles are degrees or radians.

Matrices are column-major and multiply column vectors. This matches glTF and 3D Tiles transform storage.

## Ellipsoids

```ts
import { Ellipsoid } from "@spacexr/geodesy";

const earth = Ellipsoid.WGS84;

console.log(earth.semiMajorAxis); // 6378137 metres
console.log(earth.semiMinorAxis); // 6356752.314245179 metres
console.log(earth.inverseFlattening); // 298.257223563

const mars = Ellipsoid.fromAxes("Mars", 3396190, 3376200);
const moon = Ellipsoid.sphere("Moon", 1737400);
```

Included reference ellipsoids are WGS84, GRS80, GRS67, ANS, WGS72, Clarke 1858 and Clarke 1880. Applications can create additional oblate ellipsoids from axes, flattening or inverse flattening.

### Lines, rays and scaled space

An ellipsoid intersects a straight line or a half-line exactly, without replacing the body by a sphere:

```ts
const origin = { x: 7000000, y: 0, z: 0 }; // ECEF metres
const direction = { x: -1, y: 0, z: 0 }; // unit vector, ECEF axes

const line = earth.intersectLine(origin, direction); // { near, far }, signed distances in metres
const ray = earth.intersectRay(origin, direction); // forward part inside the ellipsoid, or undefined
```

Distances are counted from the origin in multiples of the direction length, so they are metres when the direction is a unit vector. `intersectLine` returns both crossings of the infinite line, a negative distance lying behind the origin. `intersectRay` keeps the part of the half-line inside the ellipsoid, with `near` equal to 0 when the origin is inside. Both return `undefined` on a miss and accept an optional mutable target. A call costs one division and one square root, and a half-line that starts outside the ellipsoid and moves away from it is rejected before either.

`toScaledSpace` divides X and Y by the semi-major axis and Z by the semi-minor axis. In that space the ellipsoid is the unit sphere and straight lines stay straight, which turns visibility and horizon tests into short exact computations. `fromScaledSpace` is the inverse. The transform preserves neither lengths nor angles: the norm of a scaled position is not a height.

## Geodetic to ECEF

```ts
import { GeodeticSystem } from "@spacexr/geodesy";

const system = GeodeticSystem.WGS84;

const ecef = system.geodeticDegreesToEcef(
    48.8566, // latitude
    2.3522, // longitude
    35, // ellipsoidal height
);

const geodetic = system.ecefToGeodeticDegrees(ecef);
```

Equivalent `geodeticRadiansToEcef` and `ecefToGeodeticRadians` methods are provided for formats such as 3D Tiles regions, whose longitudes and latitudes are serialized in radians.

Every conversion accepts an optional mutable target:

```ts
const target = { x: 0, y: 0, z: 0 };

system.geodeticRadiansToEcef(latitude, longitude, height, target);
```

This avoids temporary allocations during traversal, camera updates and terrain generation.

The conversion from ECEF to geodetic coordinates is solved in closed form, without iteration: it is the conversion of SpaceXR Core. It holds below the ellipsoid, at any distance above it, on the polar axis and in the equatorial plane. The longitude is the value of `Math.atan2(y, x)`, between `-PI` and `PI`.

SpaceXR Core gives no answer in a zone around the centre of the ellipsoid. With `a` and `b` the semi-axes and `e` the eccentricity, that zone reaches `2 e^2 a` from the centre in the equatorial plane and `2 e^2 a^2 / b` on the polar axis: 85 km for the Earth, 42 % of the semi-major axis for an ellipsoid whose axes differ by 10 %, and beyond the poles of an ellipsoid whose axis ratio `b / a` is 0.8165 or less. In that zone the methods take a fallback path, an iterative search of the closest point of the ellipsoid, as accurate as the closed form and of similar cost.

Only the points that have no unique geodetic latitude throw a `RangeError`: the centre of the ellipsoid, and the points of the equatorial plane closer than `e^2 a` to the polar axis (42.7 km for the Earth), for which one point of each hemisphere of the ellipsoid is equally close. A sphere refuses its centre only.

## Local ENU and NED frames

```ts
const localFrame = system.createLocalTangentPlaneDegrees(48.8566, 2.3522, 35);

const localEnu = localFrame.ecefToEnu(ecefPoint);
const worldEcef = localFrame.enuToEcef(localEnu);

const localNed = localFrame.ecefToNed(ecefPoint);
```

The local frame is immutable. Its `basis` is the canonical east, north, up tangent basis expressed as ECEF unit vectors. ENU and NED are two coordinate conventions derived from that single basis, so they cannot drift apart.

It exposes defensive copies of its basis and transform matrices:

```ts
const basis = localFrame.basis;
const ecefToEnu = localFrame.ecefToEnuMatrix;
const enuToEcef = localFrame.enuToEcefMatrix;
const ecefToNed = localFrame.ecefToNedMatrix;
const nedToEcef = localFrame.nedToEcefMatrix;
```

The conventions are:

```text
ENU = [east, north, up]
NED = [north, east, -up]
```

NED is the local navigation convention commonly used in aviation and inertial navigation. An aircraft body frame such as FRD, forward, right, down, is a separate orientation layer derived from NED through heading, pitch and roll. It is deliberately not embedded in the geodetic tangent basis.

This model replaces the mutable ENU state and event dependency that existed in the original SpaceXR implementation. Applications can create a new local frame when their floating origin changes without mutating the planetary reference system.

A map draped on a curved terrain by its east and north is a projection onto the tangent plane along the up axis of the origin. `enuPlaneToGeodeticDegrees` and `enuPlaneToGeodeticRadians` invert it: they return the point at a given ellipsoidal height on the vertical line of the origin through an east, north position, so that a map pixel lands on the ground right under it, also far from the origin where the surface falls below the plane.

```ts
const pixel = localFrame.enuPlaneToGeodeticDegrees(250000, -120000, 35);
```

## Transverse Mercator and UTM

`TransverseMercatorProjection` implements the ellipsoidal transverse Mercator projection with the sixth-order Kruger series described by Karney (2011). The error stays below one millimetre across a UTM zone. `UtmProjection` specializes it with the UTM scale factor of 0.9996, a false easting of 500,000 m and a southern false northing of 10,000,000 m.

```ts
import { Ellipsoid, GeodeticSystem, UtmProjection, utmZoneFromDegrees } from "@spacexr/geodesy";

// NAD83 / UTM zone 18N (EPSG:26918) uses the GRS80 ellipsoid.
const utm = new UtmProjection(18, "N", Ellipsoid.GRS80);

const geodetic = utm.projectedToGeodeticDegrees(438705.189, 5830304.72, 254.085);
const projected = utm.geodeticDegreesToProjected(geodetic.latitude, geodetic.longitude);

const ecef = new GeodeticSystem(Ellipsoid.GRS80).geodeticDegreesToEcef(geodetic.latitude, geodetic.longitude, geodetic.height);

const zone = utmZoneFromDegrees(52.6, -75.9); // 18
```

Pass the ellipsoid of the horizontal datum: WGS84 for WGS 84, GRS80 for NAD83, NAD83(CSRS) and ETRS89. The projection does not perform datum transformations, and the height argument is copied unchanged, so an orthometric elevation remains orthometric.

A `latitudeOfOriginRadians` option counts northings from another parallel than the equator (EPSG method 9807), as national grids such as the British National Grid do.

## Lambert conformal conic

`LambertConformalConicProjection` implements the ellipsoidal Lambert conformal conic projection with the closed formulas of IOGP Guidance Note 7-2. Give one standard parallel and a scale factor (EPSG method 9801), or two standard parallels (EPSG method 9802). Southern cones are supported.

```ts
import { DEGREES_TO_RADIANS, Ellipsoid, LambertConformalConicProjection } from "@spacexr/geodesy";

// NAD83 / Quebec Lambert (EPSG:32198).
const quebec = new LambertConformalConicProjection({
    ellipsoid: Ellipsoid.GRS80,
    latitudeOfOriginRadians: 44 * DEGREES_TO_RADIANS,
    centralMeridianRadians: -68.5 * DEGREES_TO_RADIANS,
    standardParallel1Radians: 60 * DEGREES_TO_RADIANS,
    standardParallel2Radians: 46 * DEGREES_TO_RADIANS,
});

const projected = quebec.geodeticDegreesToProjected(52.6, -75.9);
const geodetic = quebec.projectedToGeodeticDegrees(projected.easting, projected.northing);
```

## Web Mercator

`WebMercatorProjection` is EPSG:3857, the system of web map tiles: geodetic coordinates projected with the spherical Mercator formulas on a sphere of the WGS84 semi-major axis. It is not conformal on the ellipsoid and is not meant for survey data. `WEB_MERCATOR_MAX_LATITUDE_DEGREES` is the latitude at which the tiled map is square.

## Choosing a projection at run time

Every projection implements `IMapProjection`, so an application can resolve a coordinate reference system once, for example from an EPSG code or a `.prj` file, and convert through the interface without knowing the projection behind it.

`crsTransform` does this from the text of a system: an EPSG code, the WKT of a `.prj`, or a PROJ string. It performs no datum transformation and throws a `CrsError` for a definition it cannot read.

```ts
import { crsTransform } from "@spacexr/geodesy";

const sweref = crsTransform("EPSG:3006");
const [longitude, latitude] = sweref.toLonLat(615000, 6762000);
const [easting, northing] = sweref.fromLonLat(longitude, latitude);
```

## Migration from SpaceXR Core

The package preserves the useful concepts while making units and state explicit:

| SpaceXR Core API                                      | `@spacexr/geodesy` API                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `Ellipsoid.FromAAndInverseF(...)`                     | `Ellipsoid.fromSemiMajorAxisAndInverseFlattening(...)`                 |
| `Ellipsoid.FromAAndF(...)`                            | `Ellipsoid.fromSemiMajorAxisAndFlattening(...)`                        |
| `GeodeticSystem.Default`                              | `GeodeticSystem.WGS84`                                                 |
| `geodeticFloatToCartesianToRef(..., deg)`             | `geodeticDegreesToEcef(...)` or `geodeticRadiansToEcef(...)`           |
| `cartesianToGeodetic(...)`                            | `ecefToGeodeticDegrees(...)` or `ecefToGeodeticRadians(...)`           |
| mutable `ENUReference`, transform and observable      | immutable `LocalTangentPlane` returned by `createLocalTangentPlane...` |
| public underscore-prefixed ellipsoid calculation data | documented immutable properties and curvature methods                  |

The old `MapScale` utility is not part of this numerical kernel because it depends on tile metrics, display resolution and level-of-detail policy. Those concerns belong to the tiling or presentation layer. The legacy flat-Earth and spherical route calculators are also outside version 0.1. Their distance approximations can be introduced later as an independent geodesic module with explicit angular units and dedicated accuracy tests.

## 3D Tiles integration

`@spacexr/3d-tiles-runtime` consumes this package through its ECEF spatial adapter:

```ts
import { Ellipsoid, GeodeticSystem } from "@spacexr/geodesy";
import { EcefSpatialMetric } from "@spacexr/3d-tiles-runtime";

const mars = Ellipsoid.fromAxes("Mars", 3396190, 3376200);
const metric = new EcefSpatialMetric({
    geodeticSystem: new GeodeticSystem(mars),
});
```

The geodesy package owns ellipsoid and coordinate mathematics. The 3D Tiles runtime remains responsible for tile transforms, bounding volumes, visibility, horizon culling and screen-space error.

## API documentation

Every exported class, interface, constant and method carries JSDoc-compatible TSDoc, including parameter units, return units, coordinate axes and numerical edge cases.

Generate the browsable API site with:

```bash
npm run docs
```

The generated site is written to `docs/api/`.

## Development

```bash
npm install
npm run check
```

`npm run check` verifies formatting, lint rules, TypeScript types, numerical tests, the production package and the generated API documentation.

The package can also be inspected before publishing:

```bash
npm pack --dry-run
```

## Release

Publication is performed by the GitHub Actions `release` workflow with npm trusted publishing and provenance. See [RELEASING.md](https://github.com/pandaGaume/geodesy_ts/blob/main/RELEASING.md).

## Brand assets

The pixel-art globe represents an oblate reference ellipsoid, its geodetic grid and a local tangent frame.

<p align="center">
  <img src="https://raw.githubusercontent.com/pandaGaume/geodesy_ts/main/assets/brand/geodesy-icon.png" alt="SpaceXR Geodesy icon" width="220">
</p>

- [Horizontal logo](https://github.com/pandaGaume/geodesy_ts/blob/main/assets/brand/geodesy-logo.png)
- [Square icon](https://github.com/pandaGaume/geodesy_ts/blob/main/assets/brand/geodesy-icon.png)

## License

Apache-2.0. See [LICENSE](LICENSE).
