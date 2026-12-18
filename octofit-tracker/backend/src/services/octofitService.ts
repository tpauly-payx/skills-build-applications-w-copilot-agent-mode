import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isValidObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(_input: unknown) {
  if (!_input || typeof _input !== 'object') {
    throw httpError(400, 'Activity input is required');
  }
  const input = _input as { userId?: unknown; teamId?: unknown; type?: unknown; minutes?: unknown };
  if (!isValidObjectId(input.userId) || !isValidObjectId(input.teamId)) {
    throw httpError(400, 'A valid userId and teamId are required');
  }
  if (typeof input.type !== 'string' || input.type.trim().length === 0) {
    throw httpError(400, 'Activity type is required');
  }
  if (typeof input.minutes !== 'number' || !Number.isFinite(input.minutes) || input.minutes < 1) {
    throw httpError(400, 'Minutes must be a positive number');
  }
  const [user, team] = await Promise.all([
    User.findById(input.userId),
    Team.findById(input.teamId),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  return Activity.create({
    user: user._id,
    team: team._id,
    type: input.type.trim(),
    minutes: input.minutes,
    points: input.minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(_input: unknown) {
  if (!_input || typeof _input !== 'object') {
    throw httpError(400, 'Team input is required');
  }
  const input = _input as { name?: unknown; mascot?: unknown; members?: unknown };
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    throw httpError(400, 'Team name is required');
  }
  if (typeof input.mascot !== 'string' || input.mascot.trim().length === 0) {
    throw httpError(400, 'Team mascot is required');
  }
  if (input.members !== undefined && !Array.isArray(input.members)) {
    throw httpError(400, 'Team members must be an array');
  }
  const memberIds = input.members as unknown[] | undefined;
  if (memberIds?.some((memberId) => !isValidObjectId(memberId))) {
    throw httpError(400, 'Every team member must have a valid ID');
  }
  const uniqueMemberIds = [...new Set(memberIds ?? [])] as string[];
  if (uniqueMemberIds.length > 0) {
    const members = await User.find({ _id: { $in: uniqueMemberIds } }).select('_id');
    if (members.length !== uniqueMemberIds.length) throw httpError(404, 'One or more team members were not found');
  }
  const team = await Team.create({
    name: input.name.trim(),
    mascot: input.mascot.trim(),
    members: uniqueMemberIds,
  });
  if (uniqueMemberIds.length > 0) {
    await User.updateMany({ _id: { $in: uniqueMemberIds } }, { $set: { team: team._id } });
  }
  return team;
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const teamIds = totals.map((entry) => entry._id);
  const teams = await Team.find({ _id: { $in: teamIds } }).lean();
  const teamNames = new Map(teams.map((team) => [team._id.toString(), team.name]));
  return totals
    .map((entry) => ({
      teamName: teamNames.get(entry._id.toString()) ?? 'Unknown team',
      totalPoints: entry.totalPoints,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.trim().toLowerCase() });
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const goal = user.fitnessGoal?.toLowerCase() ?? '';
  const activityType = recentActivity?.type?.toLowerCase() ?? '';
  let workouts = await Workout.find().limit(0).lean();
  if (activityType) {
    workouts = await Workout.find({ focus: activityType }).lean();
  }
  if (workouts.length === 0 && goal) {
    workouts = await Workout.find({ focus: goal }).lean();
  }
  if (workouts.length === 0) {
    workouts = await Workout.find().limit(1).lean();
  }

  return workouts.map((workout) => ({
    ...workout,
    reason: recentActivity
      ? `Your recent ${recentActivity.type} activity suggests this ${workout.focus} workout.`
      : `This workout supports your ${workout.focus} fitness goal.`,
  }));
}

export { User };
