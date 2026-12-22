const OWN_CRATE = /^playdqmj1-/;

function component([name, version, license]) {
  const reference = `${name}@${version}`;
  return {
    type: "library",
    "bom-ref": reference,
    name,
    version,
    licenses: [{ expression: license.replaceAll("/", " OR ") }],
    ...(OWN_CRATE.test(name) ? {} : { purl: `pkg:cargo/${reference}` }),
  };
}

export function billOfMaterials({ name, version, commit, client, date, crates }) {
  const rows = crates.trimEnd().split("\n").map((line) => line.split("\t"));
  const broken = rows.find((row) => row.length !== 3 || row.includes(""));
  if (broken) throw new Error(`"${broken.join(" ")}" is not a crate, a version and a license`);
  const components = rows.map(component);
  const site = `${name}@${version}`;
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp: new Date(date * 1000).toISOString(),
      component: {
        type: "application",
        "bom-ref": site,
        name,
        version,
        purl: `pkg:github/fantasmaglad/${name}@${commit}`,
        properties: [{ name: "playdqmj1:client", value: client }],
      },
    },
    components,
    dependencies: [{ ref: site, dependsOn: components.map((entry) => entry["bom-ref"]) }],
  };
}
