import { describe, it, expect, beforeEach } from "vitest";

const OWNER = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM";
const ALICE = "ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5";
const BOB = "ST2CY5V39SGS3V9QU56TAXM2KG8M6XX6J6X7N5B7";
const TOTAL_SUPPLY = 100000000000000000n;

interface Stake {
  amount: bigint;
  unlockHeight: bigint;
  rewardRate: bigint;
}

class TerraTokenMock {
  balances = new Map<string, bigint>();
  allowances = new Map<string, Map<string, bigint>>();
  stakes = new Map<string, Map<bigint, Stake>>();
  paused = false;
  minter = OWNER;
  lastMintHeight = 0n;
  blockHeight = 0n;
  caller = OWNER;

  constructor() {
    this.balances = new Map();
    this.allowances = new Map();
    this.stakes = new Map();
    this.paused = false;
    this.minter = OWNER;
    this.lastMintHeight = 0n;
    this.blockHeight = 0n;
    this.caller = OWNER;
    this.mint(TOTAL_SUPPLY, OWNER);
  }

  setCaller(principal: string) {
    this.caller = principal;
  }

  getTotalSupply(): bigint {
    return Array.from(this.balances.values()).reduce((sum, bal) => sum + bal, 0n);
  }

  getBalance(account: string): bigint {
    return this.balances.get(account) ?? 0n;
  }

  getAllowance(owner: string, spender: string): bigint {
    return this.allowances.get(owner)?.get(spender) ?? 0n;
  }

  getStake(staker: string, lockHeight: bigint): Stake | undefined {
    return this.stakes.get(staker)?.get(lockHeight);
  }

  transfer(amount: bigint, sender: string, recipient: string): boolean {
    if (this.caller !== sender) return false;
    if (this.paused) return false;
    const senderBal = this.getBalance(sender);
    if (senderBal < amount) return false;
    this.balances.set(sender, senderBal - amount);
    this.balances.set(recipient, this.getBalance(recipient) + amount);
    return true;
  }

  approve(spender: string, amount: bigint): boolean {
    if (this.paused) return false;
    const owner = this.caller;
    let ownerAllow = this.allowances.get(owner) ?? new Map();
    ownerAllow.set(spender, amount);
    this.allowances.set(owner, ownerAllow);
    return true;
  }

  transferFrom(owner: string, spender: string, amount: bigint): boolean {
    if (this.caller !== spender) return false;
    if (this.paused) return false;
    const allowMap = this.allowances.get(owner);
    if (!allowMap) return false;
    const allowance = allowMap.get(spender) ?? 0n;
    if (allowance < amount) return false;
    allowMap.set(spender, allowance - amount);
    return this.transfer(amount, owner, this.caller);
  }

  mint(amount: bigint, recipient: string): boolean {
    if (this.caller !== this.minter) return false;
    if (this.paused) return false;
    if (amount <= 0n) return false;
    const current = this.getTotalSupply();
    if (current + amount > TOTAL_SUPPLY) return false;
    this.balances.set(recipient, this.getBalance(recipient) + amount);
    this.lastMintHeight = this.blockHeight;
    return true;
  }

  burn(amount: bigint): boolean {
    if (this.paused) return false;
    const bal = this.getBalance(this.caller);
    if (bal < amount) return false;
    this.balances.set(this.caller, bal - amount);
    return true;
  }

  pause(): boolean {
    if (this.caller !== OWNER) return false;
    if (this.paused) return false;
    this.paused = true;
    return true;
  }

  unpause(): boolean {
    if (this.caller !== OWNER) return false;
    if (!this.paused) return false;
    this.paused = false;
    return true;
  }

  setMinter(newMinter: string): boolean {
    if (this.caller !== OWNER) return false;
    this.minter = newMinter;
    return true;
  }

  stake(amount: bigint, lockPeriod: bigint): boolean {
    if (this.paused) return false;
    const staker = this.caller;
    const bal = this.getBalance(staker);
    if (bal < amount || amount <= 0n || lockPeriod < 1440n) return false;
    const lockHeight = this.blockHeight;
    const unlockHeight = lockHeight + lockPeriod;
    const rewardRate = lockPeriod >= 52560n ? 15n : lockPeriod >= 26280n ? 10n : 5n;
    this.balances.set(staker, bal - amount);
    let userStakes = this.stakes.get(staker) ?? new Map();
    userStakes.set(lockHeight, { amount, unlockHeight, rewardRate });
    this.stakes.set(staker, userStakes);
    return true;
  }

  unstake(lockHeight: bigint): bigint | false {
    const staker = this.caller;
    const userStakes = this.stakes.get(staker);
    if (!userStakes) return false;
    const stake = userStakes.get(lockHeight);
    if (!stake) return false;
    if (this.blockHeight < stake.unlockHeight) return false;
    const lockedBlocks = this.blockHeight - lockHeight;
    const reward = (stake.amount * stake.rewardRate * lockedBlocks) / (100n * 52560n);
    const total = stake.amount + reward;
    userStakes.delete(lockHeight);
    if (userStakes.size === 0) this.stakes.delete(staker);
    this.balances.set(staker, this.getBalance(staker) + total);
    return total;
  }
}

describe("terra-token", () => {
  let mock: TerraTokenMock;

  beforeEach(() => {
    mock = new TerraTokenMock();
  });

  it("should have correct total supply", () => {
    expect(mock.getTotalSupply()).toBe(TOTAL_SUPPLY);
  });

  it("should transfer tokens correctly", () => {
    mock.setCaller(OWNER);
    const success = mock.transfer(1000n, OWNER, BOB);
    expect(success).toBe(true);
    expect(mock.getBalance(BOB)).toBe(1000n);
  });

  it("should fail transfer when paused", () => {
    mock.setCaller(OWNER);
    mock.pause();
    const success = mock.transfer(500n, OWNER, BOB);
    expect(success).toBe(false);
    expect(mock.getBalance(BOB)).toBe(0n);
  });

  it("should reject mint exceeding total supply", () => {
    mock.setCaller(OWNER);
    const success = mock.mint(TOTAL_SUPPLY + 1n, ALICE);
    expect(success).toBe(false);
  });

  it("should stake and calculate rewards correctly", () => {
    mock.setCaller(OWNER);
    mock.transfer(10000n, OWNER, ALICE);
    mock.setCaller(ALICE);
    mock.stake(10000n, 1440n);
    mock.blockHeight += 1440n;
    const result = mock.unstake(0n);
    expect(result).toBe(10013n);
  });

  it("should reject unstake before unlock", () => {
    mock.setCaller(OWNER);
    mock.transfer(1000n, OWNER, ALICE);
    mock.setCaller(ALICE);
    mock.stake(1000n, 5000n);
    const result = mock.unstake(0n);
    expect(result).toBe(false);
  });

  it("should allow owner to pause and unpause", () => {
    mock.setCaller(OWNER);
    expect(mock.pause()).toBe(true);
    expect(mock.unpause()).toBe(true);
  });

  it("should burn tokens correctly", () => {
    mock.setCaller(OWNER);
    mock.transfer(500n, OWNER, ALICE);
    mock.setCaller(ALICE);
    const success = mock.burn(300n);
    expect(success).toBe(true);
    expect(mock.getBalance(ALICE)).toBe(200n);
  });
});