import { describe, it, expect, beforeEach, vi } from "vitest";
import { Cl, ClarityValue, uintCV, boolCV, stringUtf8CV, listCV, buffCV } from "@stacks/transactions";

interface Proposal {
  title: string;
  description: string;
  proposer: string;
  groupId: number;
  startHeight: number;
  endHeight: number;
  votesFor: number;
  votesAgainst: number;
  executed: boolean;
  passed: boolean;
  executionTx: null | Uint8Array;
  proposalType: string;
  targetContract: string;
  functionName: string;
  parameters: Uint8Array[];
}

interface Vote {
  vote: boolean;
  weight: number;
  timestamp: number;
}

interface StakeLock {
  lockedAmount: number;
  unlockHeight: number;
}

interface GroupMember {
  joinedAt: number;
  stakeAmount: number;
}

class CommunityGovernanceMock {
  state: {
    nextProposalId: number;
    minStakeAmount: number;
    defaultVotingDuration: number;
    quorumPercentage: number;
    executionDelay: number;
    proposals: Map<number, Proposal>;
    votes: Map<string, Vote>;
    stakeLocks: Map<string, StakeLock>;
    groupMembers: Map<string, GroupMember>;
    groupVotingPower: Map<number, number>;
  };
  blockHeight: number;
  caller: string;
  admin: string;
  tokenContract: string;

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextProposalId: 1,
      minStakeAmount: 1000,
      defaultVotingDuration: 2016,
      quorumPercentage: 51,
      executionDelay: 144,
      proposals: new Map(),
      votes: new Map(),
      stakeLocks: new Map(),
      groupMembers: new Map(),
      groupVotingPower: new Map(),
    };
    this.blockHeight = 1000;
    this.caller = "ST1USER";
    this.admin = "ST1ADMIN";
    this.tokenContract = "SP000000000000000000002Q6VF78.token-contract";
  }

  advanceBlocks(n: number) {
    this.blockHeight += n;
  }

  setCaller(principal: string) {
    this.caller = principal;
  }

  private getVoteKey(proposalId: number, voter: string): string {
    return `${proposalId}-${voter}`;
  }

  getProposal(proposalId: number): Proposal | null {
    return this.state.proposals.get(proposalId) || null;
  }

  getVote(proposalId: number, voter: string): Vote | null {
    return this.state.votes.get(this.getVoteKey(proposalId, voter)) || null;
  }

  getStakeLock(user: string): StakeLock | null {
    return this.state.stakeLocks.get(user) || null;
  }

  getMemberInfo(groupId: number, member: string): GroupMember | null {
    return this.state.groupMembers.get(`${groupId}-${member}`) || null;
  }

  getGroupVotingPower(groupId: number): number {
    return this.state.groupVotingPower.get(groupId) || 0;
  }

  hasVotingPower(user: string, groupId: number): boolean {
    const member = this.getMemberInfo(groupId, user);
    return member !== null && member.stakeAmount >= this.state.minStakeAmount;
  }

  createProposal(
    title: string,
    description: string,
    groupId: number,
    duration: number,
    proposalType: string,
    targetContract: string,
    functionName: string,
    parameters: Uint8Array[]
  ): { ok: boolean; value: number | number } {
    if (duration <= 144 || duration > 10080) return { ok: false, value: 117 };
    if (!this.hasVotingPower(this.caller, groupId)) return { ok: false, value: 112 };

    const proposalId = this.state.nextProposalId++;
    const startHeight = this.blockHeight;
    const endHeight = startHeight + duration;

    this.state.proposals.set(proposalId, {
      title,
      description,
      proposer: this.caller,
      groupId,
      startHeight,
      endHeight,
      votesFor: 0,
      votesAgainst: 0,
      executed: false,
      passed: false,
      executionTx: null,
      proposalType,
      targetContract,
      functionName,
      parameters,
    });

    return { ok: true, value: proposalId };
  }

  voteOnProposal(proposalId: number, voteFor: boolean): { ok: boolean; value: boolean | number } {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: 101 };
    if (this.blockHeight >= proposal.endHeight) return { ok: false, value: 103 };

    const voteKey = this.getVoteKey(proposalId, this.caller);
    if (this.state.votes.has(voteKey)) return { ok: false, value: 102 };

    const votingPower = this.getMemberInfo(proposal.groupId, this.caller)?.stakeAmount || 0;
    if (votingPower === 0) return { ok: false, value: 104 };

    this.state.votes.set(voteKey, { vote: voteFor, weight: votingPower, timestamp: this.blockHeight });

    if (voteFor) {
      proposal.votesFor += votingPower;
    } else {
      proposal.votesAgainst += votingPower;
    }

    return { ok: true, value: true };
  }

  executeProposal(proposalId: number): { ok: boolean; value: boolean | number } {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: 101 };
    if (proposal.executed) return { ok: false, value: 106 };
    if (this.blockHeight < proposal.endHeight) return { ok: false, value: 103 };
    if (this.blockHeight < proposal.endHeight + this.state.executionDelay) return { ok: false, value: 113 };

    const totalVotes = proposal.votesFor + proposal.votesAgainst;
    const groupPower = this.getGroupVotingPower(proposal.groupId);
    const quorumNeeded = Math.floor((groupPower * this.state.quorumPercentage) / 100);

    if (totalVotes < quorumNeeded) return { ok: false, value: 114 };

    const passed = proposal.votesFor > totalVotes / 2;
    proposal.executed = true;
    proposal.passed = passed;

    return { ok: true, value: passed };
  }

  stakeForGovernance(groupId: number, amount: number): { ok: boolean; value: boolean | number } {
    if (amount < this.state.minStakeAmount) return { ok: false, value: 104 };

    const lock = this.getStakeLock(this.caller) || { lockedAmount: 0, unlockHeight: 0 };
    const newLock = { lockedAmount: lock.lockedAmount + amount, unlockHeight: this.blockHeight + 1440 };
    this.state.stakeLocks.set(this.caller, newLock);

    const memberKey = `${groupId}-${this.caller}`;
    const member = this.state.groupMembers.get(memberKey) || { joinedAt: this.blockHeight, stakeAmount: 0 };
    const newStake = member.stakeAmount + amount;
    this.state.groupMembers.set(memberKey, { joinedAt: member.joinedAt, stakeAmount: newStake });

    const currentPower = this.getGroupVotingPower(groupId);
    this.state.groupVotingPower.set(groupId, currentPower + amount);

    return { ok: true, value: true };
  }

  unstakeFromGovernance(groupId: number, amount: number): { ok: boolean; value: boolean | number } {
    const lock = this.getStakeLock(this.caller);
    if (!lock) return { ok: false, value: 116 };
    if (lock.lockedAmount < amount) return { ok: false, value: 104 };
    if (this.blockHeight < lock.unlockHeight) return { ok: false, value: 118 };

    const member = this.getMemberInfo(groupId, this.caller);
    if (!member) return { ok: false, value: 111 };
    if (member.stakeAmount < amount) return { ok: false, value: 104 };

    const newLock = { lockedAmount: lock.lockedAmount - amount, unlockHeight: lock.unlockHeight };
    this.state.stakeLocks.set(this.caller, newLock);

    this.state.groupMembers.set(`${groupId}-${this.caller}`, {
      joinedAt: member.joinedAt,
      stakeAmount: member.stakeAmount - amount,
    });

    const currentPower = this.getGroupVotingPower(groupId);
    this.state.groupVotingPower.set(groupId, currentPower - amount);

    return { ok: true, value: true };
  }

  joinGroup(groupId: number): { ok: boolean; value: boolean | number } {
    const key = `${groupId}-${this.caller}`;
    if (this.state.groupMembers.has(key)) return { ok: false, value: 100 };

    this.state.groupMembers.set(key, { joinedAt: this.blockHeight, stakeAmount: 0 });
    return { ok: true, value: true };
  }
}

describe("CommunityGovernance", () => {
  let mock: CommunityGovernanceMock;

  beforeEach(() => {
    mock = new CommunityGovernanceMock();
    mock.reset();
  });

  it("creates a proposal successfully", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    const result = mock.createProposal(
      "Land Allocation",
      "Allocate parcel 42 to community farm",
      1,
      1008,
      "allocation",
      "ST2LAND",
      "transfer",
      [new TextEncoder().encode("data")]
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);

    const proposal = mock.getProposal(1);
    expect(proposal?.title).toBe("Land Allocation");
    expect(proposal?.groupId).toBe(1);
    expect(proposal?.endHeight).toBe(1000 + 1008);
  });

  it("rejects proposal with invalid duration", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    const result = mock.createProposal("Test", "Desc", 1, 100, "type", "ST2", "func", []);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(117);
  });

  it("allows weighted voting", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 3000);
    mock.createProposal("Test", "Desc", 1, 1008, "type", "ST2", "func", []);
    mock.setCaller("ST2USER");
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 1000);

    mock.setCaller("ST1USER");
    mock.voteOnProposal(1, true);
    mock.setCaller("ST2USER");
    mock.voteOnProposal(1, false);

    const proposal = mock.getProposal(1);
    expect(proposal?.votesFor).toBe(3000);
    expect(proposal?.votesAgainst).toBe(1000);
  });

  it("enforces quorum and majority", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 4000);
    mock.createProposal("Test", "Desc", 1, 500, "type", "ST2", "func", []);

    mock.voteOnProposal(1, true);
    mock.advanceBlocks(500);
    mock.advanceBlocks(144);

    const result = mock.executeProposal(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);

    const proposal = mock.getProposal(1);
    expect(proposal?.executed).toBe(true);
    expect(proposal?.passed).toBe(true);
  });

  it("rejects execution before delay", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 4000);
    mock.createProposal("Test", "Desc", 1, 500, "type", "ST2", "func", []);
    mock.voteOnProposal(1, true);
    mock.advanceBlocks(500);

    const result = mock.executeProposal(1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(113);
  });

  it("locks and unlocks stake correctly", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    const lock = mock.getStakeLock("ST1USER");
    expect(lock?.lockedAmount).toBe(2000);
    expect(lock?.unlockHeight).toBe(1000 + 1440);

    mock.advanceBlocks(1440);
    const result = mock.unstakeFromGovernance(1, 1000);
    expect(result.ok).toBe(true);

    const newLock = mock.getStakeLock("ST1USER");
    expect(newLock?.lockedAmount).toBe(1000);
  });

  it("prevents unstake before lock period", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    mock.advanceBlocks(1000);
    const result = mock.unstakeFromGovernance(1, 1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(118);
  });

  it("tracks group voting power", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 3000);
    mock.setCaller("ST2USER");
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);

    expect(mock.getGroupVotingPower(1)).toBe(5000);
  });

  it("prevents double voting", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    mock.createProposal("Test", "Desc", 1, 1008, "type", "ST2", "func", []);
    mock.voteOnProposal(1, true);
    const result = mock.voteOnProposal(1, false);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(102);
  });

  it("enforces minimum stake for voting", () => {
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 2000);
    mock.createProposal("Test", "Desc", 1, 1008, "type", "ST2", "func", []);
    mock.setCaller("ST2USER");
    mock.joinGroup(1);
    mock.stakeForGovernance(1, 500);
    const result = mock.voteOnProposal(1, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(104);
  });
});