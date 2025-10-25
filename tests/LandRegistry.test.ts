import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV, intCV, tupleCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PARCEL_ID = 101;
const ERR_INVALID_GIS_HASH = 102;
const ERR_INVALID_LOCATION = 103;
const ERR_INVALID_AREA = 104;
const ERR_INVALID_PARCEL_TYPE = 105;
const ERR_PARCEL_ALREADY_EXISTS = 106;
const ERR_PARCEL_NOT_FOUND = 107;
const ERR_AUTHORITY_NOT_VERIFIED = 109;
const ERR_INVALID_OWNER = 110;
const ERR_INVALID_STATUS = 111;
const ERR_INVALID_UPDATE_PARAM = 113;
const ERR_MAX_PARCELS_EXCEEDED = 114;
const ERR_INVALID_CURRENCY = 115;
const ERR_INVALID_DESCRIPTION = 116;
const ERR_INVALID_ALLOCATION = 118;
const ERR_INVALID_VERIFICATION = 119;
const ERR_INVALID_HISTORY_ENTRY = 120;

interface Parcel {
  owner: string;
  gisHash: string;
  location: { lat: number; lon: number };
  area: number;
  parcelType: string;
  description: string;
  currency: string;
  status: string;
  allocated: boolean;
  timestamp: number;
  creator: string;
}

interface ParcelUpdate {
  updateOwner: string;
  updateGisHash: string;
  updateLocation: { lat: number; lon: number };
  updateTimestamp: number;
  updater: string;
}

interface HistoryEntry {
  event: string;
  timestamp: number;
  actor: string;
}

type Result<T> = { ok: boolean; value: T };

class LandRegistryMock {
  state: {
    nextParcelId: number;
    maxParcels: number;
    registrationFee: number;
    authorityContract: string | null;
    parcels: Map<number, Parcel>;
    parcelUpdates: Map<number, ParcelUpdate>;
    parcelsByHash: Map<string, number>;
    parcelHistory: Map<number, HistoryEntry[]>;
  } = {
    nextParcelId: 0,
    maxParcels: 1000000,
    registrationFee: 500,
    authorityContract: null,
    parcels: new Map(),
    parcelUpdates: new Map(),
    parcelsByHash: new Map(),
    parcelHistory: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  hasVotePower: boolean = false;

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextParcelId: 0,
      maxParcels: 1000000,
      registrationFee: 500,
      authorityContract: null,
      parcels: new Map(),
      parcelUpdates: new Map(),
      parcelsByHash: new Map(),
      parcelHistory: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.hasVotePower = false;
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setRegistrationFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.registrationFee = newFee;
    return { ok: true, value: true };
  }

  registerParcel(
    gisHash: string,
    location: { lat: number; lon: number },
    area: number,
    parcelType: string,
    description: string,
    currency: string,
    status: string
  ): Result<number> {
    if (this.state.nextParcelId >= this.state.maxParcels) return { ok: false, value: ERR_MAX_PARCELS_EXCEEDED };
    if (!gisHash || gisHash.length > 64) return { ok: false, value: ERR_INVALID_GIS_HASH };
    if (location.lat < -90 || location.lat > 90 || location.lon < -180 || location.lon > 180) return { ok: false, value: ERR_INVALID_LOCATION };
    if (area <= 0) return { ok: false, value: ERR_INVALID_AREA };
    if (!["agricultural", "residential", "commercial", "industrial"].includes(parcelType)) return { ok: false, value: ERR_INVALID_PARCEL_TYPE };
    if (description.length > 256) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (!["active", "pending", "disputed"].includes(status)) return { ok: false, value: ERR_INVALID_STATUS };
    if (this.state.parcelsByHash.has(gisHash)) return { ok: false, value: ERR_PARCEL_ALREADY_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };

    this.stxTransfers.push({ amount: this.state.registrationFee, from: this.caller, to: this.state.authorityContract });

    const id = this.state.nextParcelId;
    const parcel: Parcel = {
      owner: this.caller,
      gisHash,
      location,
      area,
      parcelType,
      description,
      currency,
      status,
      allocated: false,
      timestamp: this.blockHeight,
      creator: this.caller,
    };
    this.state.parcels.set(id, parcel);
    this.state.parcelsByHash.set(gisHash, id);
    this.state.parcelHistory.set(id, [{ event: "registered", timestamp: this.blockHeight, actor: this.caller }]);
    this.state.nextParcelId++;
    return { ok: true, value: id };
  }

  getParcel(id: number): Parcel | null {
    return this.state.parcels.get(id) || null;
  }

  updateParcel(id: number, updateGisHash: string, updateLocation: { lat: number; lon: number }): Result<boolean> {
    const parcel = this.state.parcels.get(id);
    if (!parcel) return { ok: false, value: false };
    if (parcel.owner !== this.caller) return { ok: false, value: false };
    if (!updateGisHash || updateGisHash.length > 64) return { ok: false, value: false };
    if (updateLocation.lat < -90 || updateLocation.lat > 90 || updateLocation.lon < -180 || updateLocation.lon > 180) return { ok: false, value: false };
    if (this.state.parcelsByHash.has(updateGisHash) && this.state.parcelsByHash.get(updateGisHash) !== id) {
      return { ok: false, value: false };
    }

    const updated: Parcel = {
      ...parcel,
      gisHash: updateGisHash,
      location: updateLocation,
      timestamp: this.blockHeight,
    };
    this.state.parcels.set(id, updated);
    this.state.parcelsByHash.delete(parcel.gisHash);
    this.state.parcelsByHash.set(updateGisHash, id);
    this.state.parcelUpdates.set(id, {
      updateOwner: parcel.owner,
      updateGisHash,
      updateLocation,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    const history = this.state.parcelHistory.get(id) || [];
    this.state.parcels.set(id, updated);
    this.state.parcelHistory.set(id, [...history, { event: "updated", timestamp: this.blockHeight, actor: this.caller }]);
    return { ok: true, value: true };
  }

  allocateParcel(id: number, newOwner: string): Result<boolean> {
    const parcel = this.state.parcels.get(id);
    if (!parcel) return { ok: false, value: ERR_PARCEL_NOT_FOUND };
    if (!this.hasVotePower && this.caller !== parcel.owner) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (parcel.allocated) return { ok: false, value: ERR_INVALID_ALLOCATION };
    if (newOwner === this.caller) return { ok: false, value: ERR_INVALID_OWNER };

    const updated: Parcel = {
      ...parcel,
      owner: newOwner,
      allocated: true,
      timestamp: this.blockHeight,
    };
    this.state.parcels.set(id, updated);
    const history = this.state.parcelHistory.get(id) || [];
    this.state.parcelHistory.set(id, [...history, { event: "allocated", timestamp: this.blockHeight, actor: this.caller }]);
    return { ok: true, value: true };
  }

  transferParcel(id: number, newOwner: string): Result<boolean> {
    const parcel = this.state.parcels.get(id);
    if (!parcel) return { ok: false, value: ERR_PARCEL_NOT_FOUND };
    if (this.caller !== parcel.owner) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newOwner === this.caller) return { ok: false, value: ERR_INVALID_OWNER };

    const updated: Parcel = {
      ...parcel,
      owner: newOwner,
      timestamp: this.blockHeight,
    };
    this.state.parcels.set(id, updated);
    const history = this.state.parcelHistory.get(id) || [];
    this.state.parcelHistory.set(id, [...history, { event: "transferred", timestamp: this.blockHeight, actor: this.caller }]);
    return { ok: true, value: true };
  }

  verifyParcel(id: number, verificationEvent: string): Result<boolean> {
    const parcel = this.state.parcels.get(id);
    if (!parcel) return { ok: false, value: ERR_PARCEL_NOT_FOUND };
    const updated: Parcel = {
      ...parcel,
      status: "verified",
      timestamp: this.blockHeight,
    };
    this.state.parcels.set(id, updated);
    const history = this.state.parcelHistory.get(id) || [];
    this.state.parcelHistory.set(id, [...history, { event: verificationEvent, timestamp: this.blockHeight, actor: this.caller }]);
    return { ok: true, value: true };
  }

  addHistoryEntry(id: number, event: string): Result<boolean> {
    const parcel = this.state.parcels.get(id);
    if (!parcel) return { ok: false, value: ERR_PARCEL_NOT_FOUND };
    if (this.caller !== parcel.owner) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (event.length === 0) return { ok: false, value: ERR_INVALID_HISTORY_ENTRY };
    const history = this.state.parcelHistory.get(id) || [];
    if (history.length >= 50) return { ok: false, value: ERR_INVALID_HISTORY_ENTRY };
    this.state.parcelHistory.set(id, [...history, { event, timestamp: this.blockHeight, actor: this.caller }]);
    return { ok: true, value: true };
  }

  getParcelCount(): Result<number> {
    return { ok: true, value: this.state.nextParcelId };
  }

  checkParcelExistence(gisHash: string): Result<boolean> {
    return { ok: true, value: this.state.parcelsByHash.has(gisHash) };
  }
}

describe("LandRegistry", () => {
  let contract: LandRegistryMock;

  beforeEach(() => {
    contract = new LandRegistryMock();
    contract.reset();
  });

  it("registers a parcel successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const parcel = contract.getParcel(0);
    expect(parcel?.gisHash).toBe("hash123");
    expect(parcel?.location).toEqual({ lat: 40, lon: -74 });
    expect(parcel?.area).toBe(1000);
    expect(parcel?.parcelType).toBe("residential");
    expect(parcel?.description).toBe("Test description");
    expect(parcel?.currency).toBe("STX");
    expect(parcel?.status).toBe("active");
    expect(parcel?.allocated).toBe(false);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(1);
    expect(history?.[0].event).toBe("registered");
  });

  it("rejects duplicate parcel hashes", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.registerParcel(
      "hash123",
      { lat: 41, lon: -75 },
      2000,
      "commercial",
      "Another desc",
      "USD",
      "pending"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PARCEL_ALREADY_EXISTS);
  });

  it("rejects registration without authority contract", () => {
    const result = contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid gis hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.registerParcel(
      "",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_GIS_HASH);
  });

  it("rejects invalid location", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.registerParcel(
      "hash123",
      { lat: 100, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("updates a parcel successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "oldhash",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.updateParcel(0, "newhash", { lat: 41, lon: -75 });
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const parcel = contract.getParcel(0);
    expect(parcel?.gisHash).toBe("newhash");
    expect(parcel?.location).toEqual({ lat: 41, lon: -75 });
    const update = contract.state.parcelUpdates.get(0);
    expect(update?.updateGisHash).toBe("newhash");
    expect(update?.updateLocation).toEqual({ lat: 41, lon: -75 });
    expect(update?.updater).toBe("ST1TEST");
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(2);
    expect(history?.[1].event).toBe("updated");
  });

  it("rejects update for non-existent parcel", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.updateParcel(99, "newhash", { lat: 41, lon: -75 });
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects update by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    contract.caller = "ST3FAKE";
    const result = contract.updateParcel(0, "newhash", { lat: 41, lon: -75 });
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("allocates a parcel successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    contract.hasVotePower = true;
    const result = contract.allocateParcel(0, "ST4NEW");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const parcel = contract.getParcel(0);
    expect(parcel?.owner).toBe("ST4NEW");
    expect(parcel?.allocated).toBe(true);
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(2);
    expect(history?.[1].event).toBe("allocated");
  });

  it("transfers a parcel successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.transferParcel(0, "ST4NEW");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const parcel = contract.getParcel(0);
    expect(parcel?.owner).toBe("ST4NEW");
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(2);
    expect(history?.[1].event).toBe("transferred");
  });

  it("verifies a parcel successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.verifyParcel(0, "gis-verified");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const parcel = contract.getParcel(0);
    expect(parcel?.status).toBe("verified");
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(2);
    expect(history?.[1].event).toBe("gis-verified");
  });

  it("adds history entry successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.addHistoryEntry(0, "survey-completed");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const history = contract.state.parcelHistory.get(0);
    expect(history?.length).toBe(2);
    expect(history?.[1].event).toBe("survey-completed");
  });

  it("rejects adding history entry with empty event", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.addHistoryEntry(0, "");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HISTORY_ENTRY);
  });

  it("returns correct parcel count", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash1",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Desc1",
      "STX",
      "active"
    );
    contract.registerParcel(
      "hash2",
      { lat: 41, lon: -75 },
      2000,
      "commercial",
      "Desc2",
      "USD",
      "pending"
    );
    const result = contract.getParcelCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks parcel existence correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.registerParcel(
      "hash123",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Test description",
      "STX",
      "active"
    );
    const result = contract.checkParcelExistence("hash123");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkParcelExistence("nonexistent");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("rejects registration with max parcels exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxParcels = 1;
    contract.registerParcel(
      "hash1",
      { lat: 40, lon: -74 },
      1000,
      "residential",
      "Desc1",
      "STX",
      "active"
    );
    const result = contract.registerParcel(
      "hash2",
      { lat: 41, lon: -75 },
      2000,
      "commercial",
      "Desc2",
      "USD",
      "pending"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_PARCELS_EXCEEDED);
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});