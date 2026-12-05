import { Types } from 'mongoose';
import { Event, Ticket, Transaction } from '@/shared/models';

const RECENT_CHECKINS_LIMIT = 10;

const rate = (checkedIn: number, sold: number) => (sold === 0 ? 0 : checkedIn / sold);

/**
 * Analytics for the caller's own events. Tickets sold are counted from `Ticket`
 * docs and revenue is `sold × ticketPrice`: `remainingQuota` can be decremented
 * twice (API + listener) and the listener overwrites mint tx prices with 0.
 */
export async function getOrganizerAnalyticsService(organizerId: string) {
  const events = await Event.find({ organizerId }).sort({ eventDate: 1 }).lean();
  const eventIds = events.map((e) => e._id as Types.ObjectId);

  const counts = await Ticket.aggregate<{ _id: Types.ObjectId; ticketsSold: number; checkedIn: number }>([
    { $match: { eventId: { $in: eventIds } } },
    {
      $group: {
        _id: '$eventId',
        ticketsSold: { $sum: 1 },
        checkedIn: { $sum: { $cond: ['$isUsed', 1, 0] } },
      },
    },
  ]);
  const countsById = new Map(counts.map((c) => [c._id.toString(), c]));

  const eventStats = events.map((e) => {
    const { ticketsSold = 0, checkedIn = 0 } = countsById.get(e._id.toString()) ?? {};
    return {
      id: e._id.toString(),
      name: e.name,
      status: e.status,
      eventDate: e.eventDate,
      posterCID: e.posterCID,
      ticketPrice: e.ticketPrice,
      totalCapacity: e.totalCapacity,
      remainingQuota: e.remainingQuota,
      ticketsSold,
      revenue: ticketsSold * e.ticketPrice,
      checkedIn,
      attendanceRate: rate(checkedIn, ticketsSold),
    };
  });

  const ticketsSold = eventStats.reduce((sum, e) => sum + e.ticketsSold, 0);
  const checkedIn = eventStats.reduce((sum, e) => sum + e.checkedIn, 0);
  const totals = {
    events: eventStats.length,
    ticketsSold,
    revenue: eventStats.reduce((sum, e) => sum + e.revenue, 0),
    checkedIn,
    attendanceRate: rate(checkedIn, ticketsSold),
  };

  const usedTickets = await Ticket.find({ eventId: { $in: eventIds }, isUsed: true })
    .sort({ usedAt: -1 })
    .limit(RECENT_CHECKINS_LIMIT)
    .lean();
  const redeems = await Transaction.find({
    type: 'redeem',
    tokenId: { $in: usedTickets.map((t) => t.tokenId) },
  }).lean();
  const redeemTxByToken = new Map(redeems.map((tx) => [tx.tokenId, tx.txHash]));
  const nameById = new Map(events.map((e) => [e._id.toString(), e.name]));

  const recentCheckIns = usedTickets.map((t) => ({
    tokenId: t.tokenId,
    eventId: t.eventId.toString(),
    eventName: nameById.get(t.eventId.toString()) ?? '',
    wallet: t.ownerWallet,
    usedAt: t.usedAt,
    txHash: redeemTxByToken.get(t.tokenId) ?? '',
  }));

  return { totals, events: eventStats, recentCheckIns };
}
