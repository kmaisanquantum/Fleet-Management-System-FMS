import { describe, expect, it } from "vitest";
import {
  adapterCatalog,
  genericHttpAdapter,
  getDeviceAdapter,
  resolveDeviceAdapter,
} from "./index";

describe("device adapters", () => {
  it("resolves the built-in Teltonika and MeshSat adapters", () => {
    expect(getDeviceAdapter("teltonika-codec12")?.transportType).toBe("teltonika");
    expect(getDeviceAdapter("meshsat-json")?.transportType).toBe("meshsat");
    expect(getDeviceAdapter("generic-http")?.transportType).toBe("generic");
  });

  it("falls back to the generic adapter for unknown or legacy transports", () => {
    expect(resolveDeviceAdapter("unknown", "unknown").key).toBe(genericHttpAdapter.key);
    expect(resolveDeviceAdapter(null, "teltonika").key).toBe("teltonika-codec12");
    expect(resolveDeviceAdapter(null, "meshsat").key).toBe("meshsat-json");
    expect(resolveDeviceAdapter(null, "vendor-specific")).toBe(genericHttpAdapter);
  });

  it("marks only Teltonika as remotely configurable and command-capable", () => {
    const catalog = adapterCatalog();
    expect(catalog.find((adapter) => adapter.key === "teltonika-codec12")).toMatchObject({
      supports_configuration: true,
      supports_commands: true,
    });
    expect(catalog.find((adapter) => adapter.key === "generic-http")).toMatchObject({
      supports_configuration: false,
      supports_commands: false,
    });
    expect(catalog.find((adapter) => adapter.key === "meshsat-json")).toMatchObject({
      supports_configuration: false,
      supports_commands: false,
    });
  });
});
