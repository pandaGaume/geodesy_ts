import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CrsError, crsTransform, resolveCrs, utmZoneOfCrs, type CrsErrorCode } from "../src";

/** Positions of known systems: [longitude, latitude, x, y] per point, computed by an independent implementation. */
const reference = JSON.parse(readFileSync(new URL("./crs-reference.json", import.meta.url), "utf8")) as {
    systems: { crs: string; points: [number, number, number, number][] }[];
};
const UTM_18N_WKT =
    'PROJCS["NAD_1983_UTM_Zone_18N",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-75.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
const WGS84_WKT =
    'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

function expectClose(actual: number, expected: number, tolerance: number, label: string): void {
    expect(Math.abs(actual - expected), `${label}: ${actual} != ${expected}`).toBeLessThanOrEqual(tolerance);
}

describe("crsTransform", () => {
    it("converts as the reference does, to 10 micrometres and back to 1e-9 degree", () => {
        expect(reference.systems.length).toBeGreaterThanOrEqual(40);
        for (const { crs, points } of reference.systems) {
            const system = crsTransform(crs);
            for (const [lon, lat, x, y] of points) {
                const [px, py] = system.fromLonLat(lon, lat);
                expectClose(px, x, 1e-5, `${crs.slice(0, 48)} x`);
                expectClose(py, y, 1e-5, `${crs.slice(0, 48)} y`);
                const [backLon, backLat] = system.toLonLat(x, y);
                expectClose(backLon, lon, 1e-9, `${crs.slice(0, 48)} longitude`);
                expectClose(backLat, lat, 1e-9, `${crs.slice(0, 48)} latitude`);
            }
        }
    });

    it("reads codes with or without their prefix, and the WKT of a .prj", () => {
        const [lon, lat] = crsTransform("EPSG:32198").toLonLat(0, 0);
        expectClose(lon, -68.5, 1e-9, "Quebec Lambert longitude of origin");
        expectClose(lat, 44, 1e-9, "Quebec Lambert latitude of origin");
        expectClose(crsTransform("32188").toLonLat(304800, 5000000)[0], -73.5, 1e-9, "MTM 8 central meridian");
        expectClose(crsTransform(UTM_18N_WKT).toLonLat(500000, 5500000)[0], -75, 1e-9, "WKT central meridian");
    });

    it("keeps the positions of a geographic system", () => {
        expect(crsTransform("EPSG:4326").toLonLat(17, 61)).toEqual([17, 61]);
        expect(crsTransform("EPSG:4326").fromLonLat(17, 61)).toEqual([17, 61]);
    });
});

describe("resolveCrs", () => {
    it("gives the definition, the label and the kind of a system", () => {
        expect(resolveCrs("2154")).toEqual({ definition: "EPSG:2154", label: "EPSG:2154", geographic: false });
        expect(resolveCrs("4326").geographic).toBe(true);
        expect(resolveCrs(UTM_18N_WKT).label).toBe("NAD_1983_UTM_Zone_18N");
        expect(resolveCrs(WGS84_WKT).geographic).toBe(true);
        expect(resolveCrs("+proj=utm +zone=18 +datum=WGS84").label).toBe("utm");
    });

    it("refuses what it cannot read, with the reason and the definition", () => {
        const refused = (crs: string, code: CrsErrorCode): void => {
            let error: unknown;
            try {
                resolveCrs(crs);
            } catch (thrown) {
                error = thrown;
            }
            expect(error, crs.slice(0, 60)).toBeInstanceOf(CrsError);
            expect((error as CrsError).code, crs.slice(0, 60)).toBe(code);
            expect((error as CrsError).crs).toBe(crs);
        };
        refused("EPSG:999999", "unknown");
        refused("EPSG:3021", "datum-unsupported");
        refused(
            'PROJCS["NAD_1927_UTM_Zone_18N",GEOGCS["GCS_North_American_1927",DATUM["D_North_American_1927",SPHEROID["Clarke_1866",6378206.4,294.9786982]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["Central_Meridian",-75.0],PARAMETER["Scale_Factor",0.9996],UNIT["Meter",1.0]]',
            "datum-unsupported",
        );
        refused(
            'PROJCS["NTF (Paris) / Lambert zone II",GEOGCS["NTF (Paris)",DATUM["NTF",SPHEROID["Clarke 1880 (IGN)",6378249.2,293.4660212936269]],PRIMEM["Paris",2.33722917],UNIT["grad",0.01570796326794897]],PROJECTION["Lambert_Conformal_Conic_1SP"],PARAMETER["latitude_of_origin",52],PARAMETER["central_meridian",0],PARAMETER["scale_factor",0.99987742],UNIT["metre",1]]',
            "datum-unsupported",
        );
        refused(
            'GEOGCS["WGS 84 shifted",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563],TOWGS84[-168,-60,320,0,0,0,0]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]',
            "datum-unsupported",
        );
        refused("+proj=utm +zone=18 +datum=NAD27 +units=m", "datum-unsupported");
        refused("+proj=lcc +lat_1=49 +lat_0=46.8 +lon_0=0 +ellps=clrk80ign +units=m", "datum-unsupported");
        refused("+proj=utm +zone=31 +ellps=intl +towgs84=-87,-98,-121 +units=m", "datum-unsupported");
        refused(
            'PROJCS["WGS 84 / Antarctic Polar Stereographic",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Polar_Stereographic"],PARAMETER["latitude_of_origin",-71],UNIT["metre",1]]',
            "projection-unsupported",
        );
        refused("+proj=merc +lon_0=0 +datum=WGS84 +units=m", "projection-unsupported");
        refused("+proj=stere +lat_0=90 +datum=WGS84", "projection-unsupported");
        refused("not a system", "unknown");
        refused('PROJCS["broken",GEOGCS[', "unknown");
        refused("+proj=utm +zone=61 +datum=WGS84", "unknown");
    });
});

describe("utmZoneOfCrs", () => {
    it("reads the WGS 84 zone of a code, a PROJ string or a WKT name, and none of another system", () => {
        expect(utmZoneOfCrs("EPSG:32618")).toEqual({ zone: 18, hemisphere: "N" });
        expect(utmZoneOfCrs("EPSG:32733")).toEqual({ zone: 33, hemisphere: "S" });
        expect(utmZoneOfCrs("+proj=utm +zone=18 +datum=WGS84 +units=m +no_defs")).toEqual({ zone: 18, hemisphere: "N" });
        expect(utmZoneOfCrs("EPSG:4326")).toBeUndefined();
        expect(utmZoneOfCrs("EPSG:2154")).toBeUndefined();
    });
});
