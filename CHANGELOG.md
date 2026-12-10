# Changelog

All notable changes to this project will be documented in this file.

The format is based on Keep a Changelog and this project follows Semantic Versioning.

## [Unreleased]

## [0.6.0] - 2026-12-10

### Added

- `resolveCrs`, `crsTransform` and `utmZoneOfCrs` read the definition of a coordinate reference system (an EPSG code, the WKT of a `.prj`, a PROJ string) and convert between that system and WGS84 longitude and latitude. `CrsError` says why a definition is refused. No dependency is added, and nothing existing changes.

## [0.5.1] - 2026-12-05

### Changed

- `GeodeticSystem.ecefToGeodeticRadians` and `ecefToGeodeticDegrees` now answer in the zone where the closed form of SpaceXR Core gives no answer and where 0.5.0 threw a `RangeError`. There they take a fallback path, an iterative search of the closest point of the ellipsoid. Outside that zone the closed form is unchanged: its results are the same as in 0.5.0, bit for bit, and it takes the same time.
- A `RangeError` is now thrown only for the points that have no unique geodetic latitude: the ellipsoid centre, and the points of the equatorial plane closer than `e^2 a` to the polar axis (42.7 km for the Earth), for which one point of each hemisphere of the ellipsoid is equally close. A sphere still refuses its centre only.
- In the measurements made for this change, against a computation with 80 significant digits on nine ellipsoids of the size of the Earth or smaller, from WGS84 to an axis ratio of 0.2, the fallback path is as accurate as the closed form: the height is within 4 nanometres from below the surface to 400 km above it, and within 15 nanometres anywhere in the zone. The latitude is within 5e-15 rad, except next to the equatorial disc that has no unique latitude, where the closest point is the most sensitive to the position: 3e-13 rad within 100 m of the disc, and 2e-9 rad at its edge. Everywhere, the forward conversion of the answer falls within 15 nanometres of the point. One conversion by the fallback path took 84 to 133 ns, where the closed form took 88 to 109 ns.

### Fixed

- The zone where 0.5.0 refused a point was larger than its documentation said. With `a` and `b` the semi-axes and `e` the eccentricity, it reaches `2 e^2 a` from the centre in the equatorial plane and `2 e^2 a^2 / b` on the polar axis: 38 % and 42 % of the semi-major axis on an ellipsoid whose axes differ by 10 %, where the documentation said 30 %. On an ellipsoid whose axis ratio `b / a` is 0.8165 or less, the zone includes the poles and the space above them, so 0.5.0 refused points on the ground and in the atmosphere of such a body: up to 1272 km above the poles for semi-axes of 6378137 m and 5000000 m. Every one of these points is now converted.

## [0.5.0] - 2026-12-05

### Added

- `Ellipsoid.intersectLine` and `Ellipsoid.intersectRay`: the exact crossing distances of a straight line, or of a half-line, with the ellipsoid, without any sphere approximation. `IEllipsoidIntersection` holds the two distances.
- `Ellipsoid.toScaledSpace` and `Ellipsoid.fromScaledSpace`: the transform to and from the scaled space where the ellipsoid is the unit sphere.

### Changed

- `Ellipsoid` holds the constants of the `Ellipsoid` class of SpaceXR Core, with their names and formulas, computed once by the constructor. Its getters read them and no longer compute anything.
- `Ellipsoid.flattening` and `Ellipsoid.inverseFlattening` return the values given at construction, as in SpaceXR Core: `Ellipsoid.WGS84.inverseFlattening` is exactly `298.257223563`. `scaled` and `clone` keep both values unchanged.
- `GeodeticSystem.ecefToGeodeticRadians` and `ecefToGeodeticDegrees` use the closed-form conversion of SpaceXR Core in place of the iterative conversion of 0.4.0. The statements are those of SpaceXR Core, except the cube root, computed by `Math.cbrt` where SpaceXR Core calls `Math.pow`: the accuracy is the same and the conversion is about a third faster. In the measurements made for this change, one conversion takes about a third of the time of 0.4.0 on WGS84 and on Mars, and about a fifth on an ellipsoid whose axes differ by 10 %.
- A point too close to the ellipsoid centre is now refused with a `RangeError`, where SpaceXR Core returns `false`: within about 1 % of the semi-major axis on WGS84, 2 % on Mars, and 30 % on an ellipsoid whose axes differ by 10 %. Version 0.4.0 returned wrong values or `NaN` there. A sphere still refuses its centre only.
- The longitude returned by `ecefToGeodeticRadians` is the value of `Math.atan2(y, x)`, in `[-PI, PI]`, as in SpaceXR Core. Version 0.4.0 reshaped it to `[-PI, PI)`, which cost up to 1.3e-15 rad of rounding (8 nm at the equator of the Earth). A point exactly on the antimeridian with `y = +0` now gives `PI`, or 180 degrees, where 0.4.0 gave `-PI`.
- `GeodeticSystem.geodeticRadiansToEcef` uses the statements of SpaceXR Core and computes the sine of the latitude once. Its results are the same as in 0.4.0, bit for bit.

### Fixed

- `ecefToGeodeticRadians` near the polar axis: the height returned by 0.4.0 went wrong as the point approached the axis. On WGS84 the error reached 4 micrometres at 1 km from the axis, 4 mm at 1 m, 0.4 m at 1 cm, and 6.5 m between 0.1 mm and 1 mm. The error is now a few nanometres at any distance from the axis.
- `ecefToGeodeticRadians` on strongly flattened ellipsoids: on an ellipsoid whose axes differ by 10 %, 0.4.0 was wrong by 2.5 cm at 2000 km below the surface and by 0.4 m halfway to the centre. The error is now a few nanometres.

## [0.4.0] - 2026-10-30

### Added

- `epsgSystem(code)`, a registry of coordinate reference systems by EPSG code, on the WGS84 and GRS80 ellipsoids: geographic WGS 84, NAD83, NAD83(CSRS), RGF93, ETRS89 and SWEREF99; Web Mercator; UTM on WGS 84, NAD83 and ETRS89; NAD83 MTM zones and Quebec Lambert; Lambert-93; SWEREF99 TM and its local zones; ETRS-TM35FIN. `IEpsgSystem`, `IEpsgGeographicSystem` and `IEpsgProjectedSystem` describe its entries.

## [0.3.1] - 2026-10-29

### Added

- `LocalTangentPlane.enuPlaneToGeodeticRadians` and `enuPlaneToGeodeticDegrees`: the point at an ellipsoidal height on the vertical line of the origin through an east, north position, the inverse of projecting onto the tangent plane by dropping the up component.

## [0.3.0] - 2026-10-29

### Added

- `LambertConformalConicProjection`, the ellipsoidal Lambert conformal conic projection with one standard parallel and a scale factor (EPSG method 9801) or two standard parallels (EPSG method 9802), including southern cones.
- `WebMercatorProjection` (EPSG:3857), with `WEB_MERCATOR_RADIUS` and `WEB_MERCATOR_MAX_LATITUDE_DEGREES`.
- `IMapProjection`, implemented by every projection, to convert through a projection chosen at run time.
- `latitudeOfOriginRadians` option of `TransverseMercatorProjection`, counting northings from a parallel other than the equator (EPSG method 9807).

## [0.2.0] - 2026-10-05

### Added

- `TransverseMercatorProjection`, an ellipsoidal transverse Mercator projection using the sixth-order Kruger series, with forward and inverse conversions in degrees or radians.
- `UtmProjection`, `utmCentralMeridianDegrees` and `utmZoneFromDegrees`, including the Norway and Svalbard zone exceptions.
- `IProjectedCoordinates` for easting and northing values in metres.

## [0.1.0] - 2026-10-05

### Added

- Initial `@spacexr/geodesy` package.
- Immutable reference ellipsoids, including WGS84, GRS80, GRS67, ANS, WGS72 and Clarke presets.
- Geodetic, ECEF, ENU and NED coordinate conversions.
- Canonical `ILocalTangentBasis` with symmetric ENU and NED transformation matrices.
- JSDoc-compatible TSDoc API documentation and TypeDoc generation.
- Continuous integration and npm trusted publishing release workflow with provenance.
