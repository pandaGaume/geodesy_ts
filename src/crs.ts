import { DEGREES_TO_RADIANS } from "./angles";
import { Ellipsoid } from "./ellipsoid";
import { epsgSystem } from "./epsg";
import { LambertConformalConicProjection } from "./lambert-conformal-conic";
import { TransverseMercatorProjection } from "./transverse-mercator";
import type { IGeodeticCoordinates, IMapProjection, IProjectedCoordinates } from "./types";
import { UtmProjection } from "./utm";
import { WebMercatorProjection } from "./web-mercator";

/**
 * Definition of a coordinate reference system, as text: an EPSG code (`EPSG:32198`, or the bare code), an OGC or ESRI
 * WKT (the `.prj` of a shapefile, WKT1 or WKT2) or a PROJ string (`+proj=utm +zone=18 +datum=WGS84`).
 *
 * Known codes are those of {@link epsgSystem}. A WKT or a PROJ string is read when its projection is transverse
 * Mercator, Lambert conformal conic or Web Mercator.
 *
 * Datums: a system on the WGS84 or GRS80 ellipsoid (WGS 84, NAD83, NAD83(CSRS), RGF93, ETRS89) is taken as WGS 84, a
 * difference of one or two metres. Other datums (NAD27, NTF, ED50, the Swedish RT90 on Bessel) and datum shifts are
 * refused.
 */
export type CrsDefinition = string;
/** What is known of a resolved coordinate reference system. */
export interface ICrsInfo {
    /** `EPSG:<code>` for a code, the text itself otherwise. */
    definition: CrsDefinition;
    /** Short label: the EPSG code, the name of a WKT or the projection of a PROJ string. */
    label: string;
    /** Whether positions are longitude and latitude in degrees rather than eastings and northings. */
    geographic: boolean;
}

/** Converts between a system and WGS84 longitude and latitude, in degrees. */
export interface ICrsTransform {
    /**
     * Converts a position of the system to geodetic coordinates.
     *
     * @param x - Easting in the unit of the system, or longitude in degrees.
     * @param y - Northing in the unit of the system, or latitude in degrees.
     * @returns Longitude then latitude, in degrees.
     */
    toLonLat(x: number, y: number): [number, number];
    /**
     * Converts geodetic coordinates to a position of the system.
     *
     * @param lon - Longitude in degrees.
     * @param lat - Latitude in degrees.
     * @returns Easting then northing in the unit of the system, or longitude then latitude in degrees.
     */
    fromLonLat(lon: number, lat: number): [number, number];
}

/** A resolved system: longitude and latitude, or a projection whose coordinates are `unit` metres each. */
type CrsSystem = { geographic: true } | { geographic: false; projection: IMapProjection; unit: number };
interface IResolvedCrs {
    info: ICrsInfo;
    system: CrsSystem;
}

/** Why a definition is refused: not understood, on an unsupported datum, or through an unsupported projection. */
export type CrsErrorCode = "unknown" | "datum-unsupported" | "projection-unsupported";

const CRS_ERROR_MESSAGES: Record<CrsErrorCode, string> = {
    unknown: "Unknown coordinate reference system",
    "datum-unsupported": "Unsupported datum, only WGS 84 and systems on the GRS80 ellipsoid are accepted",
    "projection-unsupported": "Unsupported projection, only transverse Mercator, Lambert conformal conic and Web Mercator are accepted",
};

/** A definition that cannot be read, with what an application needs to say it in its own words. */
export class CrsError extends Error {
    /** Name of the error class. */
    public override readonly name = "CrsError";

    /**
     * @param code - Why the definition is refused.
     * @param crs - The definition, as given.
     * @param projection - Name of the projection, when it is what is refused.
     */
    public constructor(
        public readonly code: CrsErrorCode,
        public readonly crs: string,
        public readonly projection: string = "",
    ) {
        super(`${CRS_ERROR_MESSAGES[code]}: ${projection ? `${projection}, ` : ""}${crs.slice(0, 80)}`);
    }
}

const GEOGRAPHIC: CrsSystem = { geographic: true };
/** RT90 (Bessel 1841, EPSG:2400 and 3019 to 3024): a datum shift away from SWEREF99, refused by name. */
const RT90_CODES = new Set([2400, 3019, 3020, 3021, 3022, 3023, 3024, 4124]);
const projected = (projection: IMapProjection, unit = 1): CrsSystem => ({ geographic: false, projection, unit });
const radians = (degrees: number) => degrees * DEGREES_TO_RADIANS;

/** The systems known by their EPSG code. */
function registrySystem(code: number): CrsSystem | undefined {
    const system = epsgSystem(code);
    return system && (system.kind === "geographic" ? GEOGRAPHIC : projected(system.projection));
}

/** WGS84 or GRS80, the ellipsoids taken as WGS 84; any other ellipsoid means another datum. */
function datumEllipsoid(semiMajorAxis: number, inverseFlattening: number, crs: string): Ellipsoid {
    if (semiMajorAxis === 6378137 && Math.abs(inverseFlattening - Ellipsoid.GRS80.inverseFlattening) < 1e-6) return Ellipsoid.GRS80;
    if (semiMajorAxis === 6378137 && Math.abs(inverseFlattening - Ellipsoid.WGS84.inverseFlattening) < 1e-6) return Ellipsoid.WGS84;
    throw new CrsError("datum-unsupported", crs);
}

/** Projection parameters, angles in degrees and distances in metres, read from a WKT or a PROJ string. */
interface IProjectionParameters {
    method: "tm" | "lcc" | "web-mercator";
    ellipsoid: Ellipsoid;
    latitudeOfOrigin: number;
    centralMeridian: number;
    scaleFactor: number;
    falseEasting: number;
    falseNorthing: number;
    standardParallel1?: number;
    standardParallel2?: number;
}
function projectionOf(parameters: IProjectionParameters): IMapProjection {
    const common = {
        ellipsoid: parameters.ellipsoid,
        centralMeridianRadians: radians(parameters.centralMeridian),
        latitudeOfOriginRadians: radians(parameters.latitudeOfOrigin),
        scaleFactor: parameters.scaleFactor,
        falseEasting: parameters.falseEasting,
        falseNorthing: parameters.falseNorthing,
    };
    if (parameters.method === "tm") return new TransverseMercatorProjection(common);
    if (parameters.method === "lcc") {
        return new LambertConformalConicProjection({
            ...common,
            ...(parameters.standardParallel1 !== undefined ? { standardParallel1Radians: radians(parameters.standardParallel1) } : {}),
            ...(parameters.standardParallel2 !== undefined ? { standardParallel2Radians: radians(parameters.standardParallel2) } : {}),
        });
    }
    return new WebMercatorProjection({
        centralMeridianRadians: common.centralMeridianRadians,
        falseEasting: common.falseEasting,
        falseNorthing: common.falseNorthing,
    });
}

/** Lower case words joined by underscores: `Lambert Conic Conformal (2SP)` and `lambert_conic_conformal_2sp` match. */
const normalized = (name: string) =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
const METHODS: Record<string, IProjectionParameters["method"]> = {
    transverse_mercator: "tm",
    gauss_kruger: "tm",
    lambert_conformal_conic: "lcc",
    lambert_conformal_conic_1sp: "lcc",
    lambert_conformal_conic_2sp: "lcc",
    lambert_conic_conformal_1sp: "lcc",
    lambert_conic_conformal_2sp: "lcc",
    mercator_auxiliary_sphere: "web-mercator",
    popular_visualisation_pseudo_mercator: "web-mercator",
};
type ParameterName =
    | "latitudeOfOrigin"
    | "centralMeridian"
    | "scaleFactor"
    | "falseEasting"
    | "falseNorthing"
    | "standardParallel1"
    | "standardParallel2"
    | "auxiliarySphereType";
const PARAMETERS: Record<string, ParameterName> = {
    latitude_of_origin: "latitudeOfOrigin",
    latitude_of_natural_origin: "latitudeOfOrigin",
    latitude_of_false_origin: "latitudeOfOrigin",
    latitude_of_center: "latitudeOfOrigin",
    central_meridian: "centralMeridian",
    longitude_of_origin: "centralMeridian",
    longitude_of_natural_origin: "centralMeridian",
    longitude_of_false_origin: "centralMeridian",
    longitude_of_center: "centralMeridian",
    scale_factor: "scaleFactor",
    scale_factor_at_natural_origin: "scaleFactor",
    false_easting: "falseEasting",
    easting_at_false_origin: "falseEasting",
    false_northing: "falseNorthing",
    northing_at_false_origin: "falseNorthing",
    standard_parallel_1: "standardParallel1",
    latitude_of_1st_standard_parallel: "standardParallel1",
    standard_parallel_2: "standardParallel2",
    latitude_of_2nd_standard_parallel: "standardParallel2",
    auxiliary_sphere_type: "auxiliarySphereType",
};
const LINEAR_PARAMETERS = new Set<ParameterName>(["falseEasting", "falseNorthing"]);

/** A WKT element: `KEYWORD[arguments]`, each argument a quoted text, a number, a bare word or another element. */
interface IWktNode {
    keyword: string;
    args: (string | number | IWktNode)[];
}
function parseWkt(text: string): IWktNode {
    let index = 0;
    const space = () => {
        while (/\s/.test(text[index] ?? "")) index++;
    };
    const element = (): IWktNode => {
        space();
        const keyword = /^[A-Za-z][A-Za-z0-9_]*/.exec(text.slice(index))?.[0];
        if (!keyword) throw new Error("WKT keyword");
        index += keyword.length;
        space();
        const open = text[index];
        if (open !== "[" && open !== "(") throw new Error("WKT bracket");
        const close = open === "[" ? "]" : ")";
        index++;
        const args: IWktNode["args"] = [];
        for (;;) {
            space();
            const c = text[index];
            if (c === close) {
                index++;
                return { keyword: keyword.toUpperCase(), args };
            }
            if (args.length) {
                if (c !== ",") throw new Error("WKT separator");
                index++;
                space();
            }
            if (text[index] === '"') {
                let value = "";
                for (index++; ; index++) {
                    if (index >= text.length) throw new Error("WKT text");
                    if (text[index] === '"') {
                        if (text[index + 1] !== '"') break;
                        index++;
                    }
                    value += text[index];
                }
                index++;
                args.push(value);
            } else {
                const number = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(text.slice(index))?.[0];
                if (number) {
                    index += number.length;
                    args.push(Number(number));
                    continue;
                }
                const word = /^[A-Za-z][A-Za-z0-9_]*/.exec(text.slice(index))?.[0];
                if (!word) throw new Error("WKT value");
                const after = text.slice(index + word.length).trimStart()[0];
                if (after === "[" || after === "(") args.push(element());
                else {
                    index += word.length;
                    args.push(word);
                }
            }
        }
    };
    const root = element();
    space();
    if (index !== text.length) throw new Error("WKT trailing text");
    return root;
}
const children = (node: IWktNode, ...keywords: string[]) =>
    node.args.filter((arg): arg is IWktNode => typeof arg === "object" && keywords.includes(arg.keyword));
const child = (node: IWktNode, ...keywords: string[]) => children(node, ...keywords)[0];
/** The conversion factor of a unit element (radians per unit for angles, metres per unit for lengths). */
const unitFactor = (node: IWktNode | undefined) => (node && typeof node.args[1] === "number" ? node.args[1] : undefined);

const GEOGRAPHIC_KEYWORDS = ["GEOGCS", "GEOGCRS", "GEODCRS", "GEOGRAPHICCRS", "GEODETICCRS", "BASEGEOGCRS", "BASEGEODCRS"];
function wktSystem(text: string): { name: string; system: CrsSystem } {
    let root: IWktNode;
    try {
        root = parseWkt(text);
    } catch {
        throw new CrsError("unknown", text);
    }
    const name = typeof root.args[0] === "string" ? root.args[0] : root.keyword;
    const projectedCrs = ["PROJCS", "PROJCRS", "PROJECTEDCRS"].includes(root.keyword);
    const geographic = projectedCrs ? child(root, ...GEOGRAPHIC_KEYWORDS) : GEOGRAPHIC_KEYWORDS.includes(root.keyword) ? root : undefined;
    if (!geographic) throw new CrsError("unknown", text);
    // The datum: a WGS84 or GRS80 ellipsoid on the Greenwich meridian, without a datum shift.
    const datum = child(geographic, "DATUM", "TRF", "GEODETICDATUM");
    const ellipsoid = datum && child(datum, "SPHEROID", "ELLIPSOID");
    if (!ellipsoid || typeof ellipsoid.args[1] !== "number" || typeof ellipsoid.args[2] !== "number") throw new CrsError("unknown", text);
    const ellipsoidUnit = unitFactor(child(ellipsoid, "LENGTHUNIT", "UNIT")) ?? 1;
    const spheroid = datumEllipsoid(ellipsoid.args[1] * ellipsoidUnit, ellipsoid.args[2], text);
    const shift = child(datum!, "TOWGS84");
    if (shift?.args.some((value) => value !== 0)) throw new CrsError("datum-unsupported", text);
    const meridian = child(geographic, "PRIMEM");
    if (meridian && meridian.args[1] !== 0) throw new CrsError("datum-unsupported", text);
    if (!projectedCrs) return { name, system: GEOGRAPHIC };

    // The projection: WKT1 PROJECTION and PARAMETER elements of the PROJCS, or a WKT2 CONVERSION with its METHOD.
    const conversion = child(root, "CONVERSION") ?? root;
    const methodNode = child(conversion, "PROJECTION", "METHOD");
    const methodName = typeof methodNode?.args[0] === "string" ? methodNode.args[0] : "";
    const method = METHODS[normalized(methodName)];
    if (!method) throw new CrsError("projection-unsupported", text, methodName || "?");
    // WKT1 angles are in the unit of the geographic system, distances in the unit of the projected one.
    const degreesPerAngleUnit = (unitFactor(child(geographic, "UNIT", "ANGLEUNIT")) ?? DEGREES_TO_RADIANS) / DEGREES_TO_RADIANS;
    const linearUnit =
        unitFactor(child(root, "UNIT", "LENGTHUNIT")) ??
        unitFactor(child(child(root, "CS") ?? root, "LENGTHUNIT")) ??
        unitFactor(
            children(root, "AXIS")
                .map((axis) => child(axis, "LENGTHUNIT", "UNIT"))
                .find(Boolean),
        ) ??
        1;
    const values: Partial<Record<ParameterName, number>> = {};
    for (const parameter of children(conversion, "PARAMETER")) {
        const key = typeof parameter.args[0] === "string" ? PARAMETERS[normalized(parameter.args[0])] : undefined;
        if (!key || typeof parameter.args[1] !== "number") continue;
        // A WKT2 parameter carries its own unit.
        const own = child(parameter, "ANGLEUNIT", "LENGTHUNIT", "SCALEUNIT", "UNIT");
        const factor = unitFactor(own);
        let value = parameter.args[1];
        if (LINEAR_PARAMETERS.has(key)) value *= factor ?? linearUnit;
        else if (key !== "scaleFactor" && key !== "auxiliarySphereType")
            value *= factor !== undefined && own?.keyword !== "SCALEUNIT" ? factor / DEGREES_TO_RADIANS : degreesPerAngleUnit;
        values[key] = value;
    }
    if (method === "web-mercator" && (values.auxiliarySphereType ?? 0) !== 0)
        throw new CrsError("projection-unsupported", text, methodName);
    const projection = projectionOf({
        method,
        ellipsoid: spheroid,
        latitudeOfOrigin: values.latitudeOfOrigin ?? 0,
        centralMeridian: values.centralMeridian ?? 0,
        scaleFactor: values.scaleFactor ?? 1,
        falseEasting: values.falseEasting ?? 0,
        falseNorthing: values.falseNorthing ?? 0,
        ...(values.standardParallel1 !== undefined ? { standardParallel1: values.standardParallel1 } : {}),
        ...(values.standardParallel2 !== undefined ? { standardParallel2: values.standardParallel2 } : {}),
    });
    return { name, system: projected(projection, linearUnit) };
}

/** Metres per unit of the `+units` of a PROJ string. */
const PROJ_UNITS: Record<string, number> = { m: 1, km: 1000, ft: 0.3048, "us-ft": 1200 / 3937 };
function projStringSystem(text: string): { name: string; system: CrsSystem } {
    const values = new Map<string, string>();
    for (const token of text.split(/\s+/).filter(Boolean)) {
        const match = /^\+([a-z_0-9]+)(?:=(.*))?$/i.exec(token);
        if (!match) throw new CrsError("unknown", text);
        values.set(match[1]!.toLowerCase(), match[2] ?? "");
    }
    const name = values.get("proj") ?? "";
    const number = (key: string, fallback?: number): number => {
        const raw = values.get(key);
        if (raw === undefined) {
            if (fallback === undefined) throw new CrsError("unknown", text);
            return fallback;
        }
        const value = Number(raw);
        if (!Number.isFinite(value)) throw new CrsError("unknown", text);
        return value;
    };
    // Datum: WGS 84 or NAD83 (GRS80), without a shift, on the Greenwich meridian.
    if ((values.get("towgs84") ?? "0").split(",").some((value) => Number(value) !== 0)) throw new CrsError("datum-unsupported", text);
    if (values.has("nadgrids") && values.get("nadgrids") !== "@null") throw new CrsError("datum-unsupported", text);
    if ((values.get("pm") ?? "greenwich").toLowerCase() !== "greenwich" && values.get("pm") !== "0")
        throw new CrsError("datum-unsupported", text);
    const datum = values.get("datum")?.toUpperCase();
    if (datum !== undefined && datum !== "WGS84" && datum !== "NAD83") throw new CrsError("datum-unsupported", text);
    const ellps = values.get("ellps")?.toUpperCase();
    if (ellps !== undefined && ellps !== "WGS84" && ellps !== "GRS80") throw new CrsError("datum-unsupported", text);
    const sphere = values.has("r") || (values.has("a") && values.get("a") === values.get("b"));
    const ellipsoid = sphere
        ? Ellipsoid.WGS84
        : values.has("a")
          ? datumEllipsoid(number("a"), values.has("rf") ? number("rf") : number("a") / (number("a") - number("b")), text)
          : ellps === "GRS80" || datum === "NAD83"
            ? Ellipsoid.GRS80
            : Ellipsoid.WGS84;
    if (name === "longlat" || name === "latlong" || name === "lonlat" || name === "latlon") return { name, system: GEOGRAPHIC };
    const unit = values.has("to_meter") ? number("to_meter") : PROJ_UNITS[values.get("units") ?? "m"];
    if (unit === undefined) throw new CrsError("unknown", text);
    // PROJ false easting and northing are in metres whatever the units.
    const common = {
        ellipsoid,
        latitudeOfOrigin: number("lat_0", 0),
        centralMeridian: number("lon_0", 0),
        scaleFactor: number("k_0", number("k", 1)),
        falseEasting: number("x_0", 0),
        falseNorthing: number("y_0", 0),
    };
    if (name === "utm") {
        const zone = number("zone");
        if (!Number.isInteger(zone) || zone < 1 || zone > 60) throw new CrsError("unknown", text);
        return { name, system: projected(new UtmProjection(zone, values.has("south") ? "S" : "N", ellipsoid), unit) };
    }
    if (name === "tmerc") return { name, system: projected(projectionOf({ ...common, method: "tm" }), unit) };
    if (name === "lcc") {
        return {
            name,
            system: projected(
                projectionOf({
                    ...common,
                    method: "lcc",
                    standardParallel1: number("lat_1", common.latitudeOfOrigin),
                    ...(values.has("lat_2") ? { standardParallel2: number("lat_2") } : {}),
                }),
                unit,
            ),
        };
    }
    // Only the spherical Mercator of web maps; the ellipsoidal Mercator is not supported.
    if (name === "merc" && sphere && number("lat_ts", 0) === 0 && common.scaleFactor === 1)
        return { name, system: projected(projectionOf({ ...common, method: "web-mercator" }), unit) };
    throw new CrsError("projection-unsupported", text, name || "?");
}

const resolved = new Map<string, IResolvedCrs>();
function resolveSystem(input: string): IResolvedCrs {
    const text = input.trim();
    const cached = resolved.get(text);
    if (cached) return cached;
    const code = /^(?:EPSG:)?(\d{4,6})$/i.exec(text);
    let result: IResolvedCrs;
    if (code) {
        const definition = `EPSG:${code[1]}`;
        if (RT90_CODES.has(Number(code[1]))) throw new CrsError("datum-unsupported", text);
        const system = registrySystem(Number(code[1]));
        if (!system) throw new CrsError("unknown", text);
        result = { info: { definition, label: definition, geographic: system.geographic }, system };
    } else if (text.startsWith("+")) {
        const { name, system } = projStringSystem(text);
        result = { info: { definition: text, label: name, geographic: system.geographic }, system };
    } else {
        const { name, system } = wktSystem(text);
        result = { info: { definition: text, label: name, geographic: system.geographic }, system };
    }
    resolved.set(text, result);
    return result;
}

/**
 * Reads the definition of a coordinate reference system.
 *
 * @param input - `EPSG:<code>` or a bare code, a WKT or a PROJ string.
 * @returns The normalized definition, its label and its kind.
 * @throws {@link CrsError} When the definition is not understood, or its datum or projection is not supported.
 */
export function resolveCrs(input: string): ICrsInfo {
    return resolveSystem(input).info;
}

/**
 * Conversions between a coordinate reference system and WGS84 longitude and latitude.
 *
 * @param definition - `EPSG:<code>` or a bare code, a WKT or a PROJ string.
 * @returns The two conversions, reusable for any number of positions.
 * @throws {@link CrsError} When the definition is not understood, or its datum or projection is not supported.
 */
export function crsTransform(definition: CrsDefinition): ICrsTransform {
    const { system } = resolveSystem(definition);
    if (system.geographic) return { toLonLat: (x, y) => [x, y], fromLonLat: (lon, lat) => [lon, lat] };
    const { projection, unit } = system;
    // Reused targets: a layer converts thousands of points.
    const geodetic: IGeodeticCoordinates = { latitude: 0, longitude: 0, height: 0 };
    const planar: IProjectedCoordinates = { easting: 0, northing: 0 };
    return {
        toLonLat: (x, y) => {
            projection.projectedToGeodeticDegrees(x * unit, y * unit, 0, geodetic);
            return [geodetic.longitude, geodetic.latitude];
        },
        fromLonLat: (lon, lat) => {
            projection.geodeticDegreesToProjected(lat, lon, planar);
            return [planar.easting / unit, planar.northing / unit];
        },
    };
}

/**
 * The WGS 84 UTM zone a system is, read from an EPSG code (326zz north, 327zz south), a PROJ string or a WKT name.
 *
 * @param input - `EPSG:<code>` or a bare code, a WKT or a PROJ string.
 * @returns The zone and hemisphere, or `undefined` for any other system.
 * @throws {@link CrsError} When the definition is not understood, or its datum or projection is not supported.
 */
export function utmZoneOfCrs(input: string): { zone: number; hemisphere: "N" | "S" } | undefined {
    const definition = resolveCrs(input).definition;
    const zoned = (zone: number, hemisphere: "N" | "S") => (zone >= 1 && zone <= 60 ? { zone, hemisphere } : undefined);
    const epsg = /^EPSG:(32[67])(\d{2})$/i.exec(definition.trim());
    if (epsg) return zoned(Number(epsg[2]), epsg[1] === "326" ? "N" : "S");
    const projString = /\+proj=utm\b/i.test(definition) ? /\+zone=(\d{1,2})/i.exec(definition) : null;
    if (projString)
        return /\+datum=WGS84|\+ellps=WGS84/i.test(definition) || !/\+(datum|ellps)=/i.test(definition)
            ? zoned(Number(projString[1]), /\+south\b/i.test(definition) ? "S" : "N")
            : undefined;
    const wkt = /WGS[ _]?84[^"]*UTM[ _]zone[ _](\d{1,2})([NS])/i.exec(definition);
    return wkt ? zoned(Number(wkt[1]), wkt[2].toUpperCase() as "N" | "S") : undefined;
}
