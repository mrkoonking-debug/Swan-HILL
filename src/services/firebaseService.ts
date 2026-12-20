import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  limit,
  writeBatch,
  getDocs,
  deleteField
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { Booking, Room, ResortSettings, ActivityLog, PublicAvailabilitySlot, PublicRoomInfo } from '../types/pms';
import { initialRooms, initialSettings, initialLogs } from '../data/initialData';

// COLLECTIONS
const BOOKINGS_COL = 'bookings';
const ROOMS_COL = 'rooms';
const SETTINGS_COL = 'settings';
const LOGS_COL = 'logs';
const PUBLIC_AVAILABILITY_COL = 'public_availability';
const PUBLIC_ROOMS_COL = 'public_rooms';

const ROOM_SORT_ORDER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

const toPublicRoomInfo = (room: Room): PublicRoomInfo => ({
  id: room.id,
  roomNumber: room.roomNumber,
  name: room.name,
  type: room.type,
  ...(room.sizeCategory ? { sizeCategory: room.sizeCategory } : {}),
  pricePerNight: room.pricePerNight,
  status: room.status === 'maintenance' ? 'maintenance' : 'available',
  capacity: room.capacity,
  amenities: Array.isArray(room.amenities) ? room.amenities : [],
});

const syncPublicAvailabilityForBooking = async (booking: Booking): Promise<void> => {
  try {
    const publicRef = doc(db, PUBLIC_AVAILABILITY_COL, booking.id);
    if (booking.deletedAt || booking.status === 'cancelled' || booking.status === 'checked_out') {
      await deleteDoc(publicRef);
    } else {
      const slot: PublicAvailabilitySlot = {
        id: booking.id,
        roomId: booking.roomId,
        roomNumber: booking.roomNumber,
        checkInDate: booking.checkInDate,
        checkOutDate: booking.checkOutDate,
        status: booking.status === 'checked_in' ? 'checked_in' : 'confirmed',
      };
      await setDoc(publicRef, slot);
    }
  } catch (err) {
    console.warn('[Firebase] Public availability sync warning:', err);
  }
};

const syncPublicRoom = async (room: Room): Promise<void> => {
  try {
    const publicRef = doc(db, PUBLIC_ROOMS_COL, room.id);
    await setDoc(publicRef, toPublicRoomInfo(room));
  } catch (err) {
    console.warn('[Firebase] Public room sync warning:', err);
  }
};

let didSyncPublicAvailability = false;
let didSyncPublicRooms = false;

/**
 * Permanently wipe all bookings and reset all rooms to available
 */
export const purgeAllBookingsAndResetRooms = async (): Promise<void> => {
  try {
    console.log('[Firebase] Purging all bookings from Firestore...');
    const bookingsSnap = await getDocs(collection(db, BOOKINGS_COL));
    if (!bookingsSnap.empty) {
      const batch = writeBatch(db);
      bookingsSnap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
      console.log(`[Firebase] Successfully deleted ${bookingsSnap.size} bookings.`);
    }

    console.log('[Firebase] Resetting all rooms in Firestore to available...');
    const roomsSnap = await getDocs(collection(db, ROOMS_COL));
    if (!roomsSnap.empty) {
      const batch = writeBatch(db);
      roomsSnap.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          status: 'available',
          currentGuest: deleteField(),
        });
      });
      await batch.commit();
      console.log(`[Firebase] Successfully reset ${roomsSnap.size} rooms to available.`);
    }

    const publicAvailSnap = await getDocs(collection(db, PUBLIC_AVAILABILITY_COL));
    if (!publicAvailSnap.empty) {
      const batch = writeBatch(db);
      publicAvailSnap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }
  } catch (err) {
    console.error('[Firebase] Error purging all bookings:', err);
  }
};

/**
 * 1. BOOKINGS REALTIME LISTENER & SYNC
 */
export const subscribeToBookings = (onUpdate: (bookings: Booking[]) => void) => {
  try {
    // Auto purge on client startup if not yet purged for this reset
    if (typeof window !== 'undefined' && !localStorage.getItem('swanhill_purged_sept_v1')) {
      localStorage.setItem('swanhill_purged_sept_v1', 'true');
      purgeAllBookingsAndResetRooms();
    }

    const q = query(collection(db, BOOKINGS_COL));
    return onSnapshot(q, async (snapshot) => {
      if (snapshot.empty) {
        onUpdate([]);
        if (!didSyncPublicAvailability) {
          didSyncPublicAvailability = true;
          try {
            const pubSnap = await getDocs(collection(db, PUBLIC_AVAILABILITY_COL));
            if (!pubSnap.empty) {
              const batch = writeBatch(db);
              pubSnap.forEach(d => batch.delete(d.ref));
              await batch.commit();
            }
          } catch (err) {
            console.warn('[Firebase] Public availability reconcile warning:', err);
          }
        }
      } else {
        const list: Booking[] = [];
        const mockKeywords = ['สุรชัย', 'กิตติศักดิ์', 'พัชราภรณ์', 'ธนากร'];
        const mockIds = ['b-101', 'b-102', 'b-103', 'b-104'];
        let hasLegacyMock = false;

        snapshot.forEach((docSnap) => {
          const b = docSnap.data() as Booking;
          if (mockIds.includes(docSnap.id) || mockKeywords.some(k => b.guestName?.includes(k))) {
            hasLegacyMock = true;
          } else {
            list.push(b);
          }
        });

        if (hasLegacyMock) {
          console.log('[Firebase] Purging legacy mock bookings from Firestore...');
          const batch = writeBatch(db);
          snapshot.forEach((docSnap) => {
            const b = docSnap.data() as Booking;
            if (mockIds.includes(docSnap.id) || mockKeywords.some(k => b.guestName?.includes(k))) {
              batch.delete(docSnap.ref);
            }
          });
          await batch.commit();
          return;
        }

        // One-time reconciliation so existing active bookings appear on public availability page
        if (!didSyncPublicAvailability) {
          didSyncPublicAvailability = true;
          try {
            const activeMap = new Map<string, PublicAvailabilitySlot>();
            list.forEach((b) => {
              if (!b.deletedAt && b.status !== 'cancelled' && b.status !== 'checked_out') {
                activeMap.set(b.id, {
                  id: b.id,
                  roomId: b.roomId,
                  roomNumber: b.roomNumber,
                  checkInDate: b.checkInDate,
                  checkOutDate: b.checkOutDate,
                  status: b.status === 'checked_in' ? 'checked_in' : 'confirmed',
                });
              }
            });
            const pubSnap = await getDocs(collection(db, PUBLIC_AVAILABILITY_COL));
            const batch = writeBatch(db);
            let hasOps = false;
            pubSnap.forEach((pubDoc) => {
              if (!activeMap.has(pubDoc.id)) {
                batch.delete(pubDoc.ref);
                hasOps = true;
              }
            });
            activeMap.forEach((slot, id) => {
              batch.set(doc(db, PUBLIC_AVAILABILITY_COL, id), slot);
              hasOps = true;
            });
            if (hasOps) {
              await batch.commit();
            }
          } catch (err) {
            console.warn('[Firebase] Public availability reconcile warning:', err);
          }
        }

        // Sort newest first
        list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        onUpdate(list);
      }
    }, (err) => {
      console.warn('[Firebase] Firestore bookings listener warning/offline:', err);
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to bookings:', err);
    return () => {};
  }
};

/**
 * Save or update a full booking doc
 */
export const saveBookingToFirestore = async (booking: Booking): Promise<void> => {
  try {
    const ref = doc(db, BOOKINGS_COL, booking.id);
    await setDoc(ref, JSON.parse(JSON.stringify(booking)), { merge: true });
    await syncPublicAvailabilityForBooking(booking);
    console.log('[Firebase] Saved booking:', booking.bookingCode);
  } catch (err) {
    console.error('[Firebase] Error saving booking to Firestore:', err);
  }
};

/**
 * Update partial booking fields
 */
export const updateBookingInFirestore = async (bookingId: string, updates: Partial<Booking>): Promise<void> => {
  try {
    const ref = doc(db, BOOKINGS_COL, bookingId);
    await updateDoc(ref, JSON.parse(JSON.stringify(updates)));
    try {
      const publicRef = doc(db, PUBLIC_AVAILABILITY_COL, bookingId);
      if (updates.deletedAt || updates.status === 'cancelled' || updates.status === 'checked_out') {
        await deleteDoc(publicRef);
      } else {
        const publicUpdates: Partial<PublicAvailabilitySlot> = {};
        if (updates.roomId !== undefined) publicUpdates.roomId = updates.roomId;
        if (updates.roomNumber !== undefined) publicUpdates.roomNumber = updates.roomNumber;
        if (updates.checkInDate !== undefined) publicUpdates.checkInDate = updates.checkInDate;
        if (updates.checkOutDate !== undefined) publicUpdates.checkOutDate = updates.checkOutDate;
        if (updates.status === 'confirmed' || updates.status === 'checked_in') {
          publicUpdates.status = updates.status;
        }
        if (Object.keys(publicUpdates).length > 0) {
          await setDoc(publicRef, publicUpdates, { merge: true });
        }
      }
    } catch (err) {
      console.warn('[Firebase] Public availability update sync warning:', err);
    }
    console.log('[Firebase] Updated booking in Firestore:', bookingId);
  } catch (err) {
    console.error('[Firebase] Error updating booking in Firestore:', err);
  }
};

/**
 * Delete a booking doc permanently
 */
export const deleteBookingFromFirestore = async (bookingId: string): Promise<void> => {
  try {
    const ref = doc(db, BOOKINGS_COL, bookingId);
    await deleteDoc(ref);
    try {
      await deleteDoc(doc(db, PUBLIC_AVAILABILITY_COL, bookingId));
    } catch (err) {
      console.warn('[Firebase] Public availability delete sync warning:', err);
    }
    console.log('[Firebase] Deleted booking from Firestore:', bookingId);
  } catch (err) {
    console.error('[Firebase] Error deleting booking from Firestore:', err);
  }
};

/**
 * 2. ROOMS REALTIME LISTENER & SYNC
 */
export const subscribeToRooms = (onUpdate: (rooms: Room[]) => void) => {
  try {
    const q = query(collection(db, ROOMS_COL));
    return onSnapshot(q, async (snapshot) => {
      if (snapshot.empty) {
        console.log('[Firebase] Initializing default rooms in Firestore...');
        const batch = writeBatch(db);
        initialRooms.forEach((r) => {
          const ref = doc(db, ROOMS_COL, r.id);
          batch.set(ref, r);
        });
        await batch.commit();
        onUpdate(initialRooms);
      } else {
        const list: Room[] = [];
        const mockKeywords = ['สุรชัย', 'กิตติศักดิ์'];
        let hasLegacyMockGuest = false;

        snapshot.forEach((docSnap) => {
          const r = docSnap.data() as Room;
          if (mockKeywords.some(k => r.currentGuest?.name?.includes(k))) {
            hasLegacyMockGuest = true;
          }
          list.push(r);
        });

        if (hasLegacyMockGuest || list.length < 6) {
          console.log('[Firebase] Resetting rooms with authentic current occupancy...');
          const batch = writeBatch(db);
          initialRooms.forEach((r) => {
            const ref = doc(db, ROOMS_COL, r.id);
            batch.set(ref, r);
          });
          await batch.commit();
          return;
        }

        // One-time reconciliation so sanitized public room catalog stays synced
        if (!didSyncPublicRooms) {
          didSyncPublicRooms = true;
          try {
            const batch = writeBatch(db);
            list.forEach(r => {
              batch.set(doc(db, PUBLIC_ROOMS_COL, r.id), toPublicRoomInfo(r));
            });
            await batch.commit();
          } catch (err) {
            console.warn('[Firebase] Public rooms reconcile warning:', err);
          }
        }

        // Sort rooms: S1, S2, S3, S4, S5, S6
        list.sort((a, b) => ROOM_SORT_ORDER.indexOf(a.roomNumber) - ROOM_SORT_ORDER.indexOf(b.roomNumber));
        onUpdate(list);
      }
    }, (err) => {
      console.warn('[Firebase] Firestore rooms listener warning:', err);
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to rooms:', err);
    return () => {};
  }
};

export const saveRoomToFirestore = async (room: Room): Promise<void> => {
  try {
    const ref = doc(db, ROOMS_COL, room.id);
    await setDoc(ref, JSON.parse(JSON.stringify(room)), { merge: true });
    await syncPublicRoom(room);
  } catch (err) {
    console.error('[Firebase] Error saving room to Firestore:', err);
  }
};

export const batchSaveRoomsToFirestore = async (rooms: Room[]): Promise<void> => {
  try {
    const batch = writeBatch(db);
    rooms.forEach(r => {
      const ref = doc(db, ROOMS_COL, r.id);
      batch.set(ref, JSON.parse(JSON.stringify(r)), { merge: true });
      const publicRef = doc(db, PUBLIC_ROOMS_COL, r.id);
      batch.set(publicRef, toPublicRoomInfo(r));
    });
    await batch.commit();
  } catch (err) {
    console.error('[Firebase] Error batch saving rooms:', err);
  }
};

/**
 * 3. SETTINGS REALTIME LISTENER & SYNC
 */
export const subscribeToSettings = (onUpdate: (settings: ResortSettings) => void) => {
  try {
    const ref = doc(db, SETTINGS_COL, 'resort_config');
    return onSnapshot(ref, async (docSnap) => {
      if (!docSnap.exists()) {
        console.log('[Firebase] Initializing default settings in Firestore...');
        await setDoc(ref, initialSettings);
        onUpdate(initialSettings);
      } else {
        onUpdate(docSnap.data() as ResortSettings);
      }
    }, (err) => {
      console.warn('[Firebase] Firestore settings listener warning:', err);
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to settings:', err);
    return () => {};
  }
};

export const saveSettingsToFirestore = async (settings: ResortSettings): Promise<void> => {
  try {
    const ref = doc(db, SETTINGS_COL, 'resort_config');
    await setDoc(ref, JSON.parse(JSON.stringify(settings)), { merge: true });
    console.log('[Firebase] Saved resort settings to Firestore');
  } catch (err) {
    console.error('[Firebase] Error saving settings to Firestore:', err);
  }
};

/**
 * 4. LOGS REALTIME LISTENER & SYNC
 */
export const subscribeToLogs = (onUpdate: (logs: ActivityLog[]) => void) => {
  try {
    const q = query(collection(db, LOGS_COL), orderBy('timestamp', 'desc'), limit(100));
    return onSnapshot(q, async (snapshot) => {
      if (snapshot.empty) {
        onUpdate(initialLogs);
      } else {
        const list: ActivityLog[] = [];
        const mockKeywords = ['สุรชัย', 'กิตติศักดิ์'];
        let hasLegacyMockLog = false;
        snapshot.forEach((docSnap) => {
          const l = docSnap.data() as ActivityLog;
          if (mockKeywords.some(k => l.details?.includes(k))) {
            hasLegacyMockLog = true;
          } else {
            list.push(l);
          }
        });
        if (hasLegacyMockLog) {
          const batch = writeBatch(db);
          snapshot.forEach((docSnap) => {
            const l = docSnap.data() as ActivityLog;
            if (mockKeywords.some(k => l.details?.includes(k))) {
              batch.delete(docSnap.ref);
            }
          });
          initialLogs.forEach((l) => {
            const ref = doc(db, LOGS_COL, l.id);
            batch.set(ref, l);
          });
          await batch.commit();
          return;
        }
        if (list.length === 0) {
          onUpdate(initialLogs);
        } else {
          onUpdate(list);
        }
      }
    }, (err) => {
      console.warn('[Firebase] Firestore logs listener warning:', err);
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to logs:', err);
    return () => {};
  }
};

export const saveLogToFirestore = async (log: ActivityLog): Promise<void> => {
  try {
    const ref = doc(db, LOGS_COL, log.id);
    await setDoc(ref, JSON.parse(JSON.stringify(log)));
  } catch (err) {
    console.error('[Firebase] Error saving log to Firestore:', err);
  }
};

/**
 * 5. PUBLIC READ-ONLY AVAILABILITY & ROOM CATALOG LISTENERS
 */
export const subscribeToPublicRooms = (onUpdate: (rooms: PublicRoomInfo[]) => void) => {
  try {
    const q = query(collection(db, PUBLIC_ROOMS_COL));
    return onSnapshot(q, (snapshot) => {
      if (snapshot.empty) {
        onUpdate(initialRooms.map(toPublicRoomInfo));
        return;
      }
      const list: PublicRoomInfo[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PublicRoomInfo);
      });
      list.sort((a, b) => ROOM_SORT_ORDER.indexOf(a.roomNumber) - ROOM_SORT_ORDER.indexOf(b.roomNumber));
      onUpdate(list);
    }, (err) => {
      console.warn('[Firebase] Public rooms listener warning:', err);
      onUpdate(initialRooms.map(toPublicRoomInfo));
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to public rooms:', err);
    return () => {};
  }
};

export const subscribeToPublicAvailability = (onUpdate: (slots: PublicAvailabilitySlot[]) => void) => {
  try {
    const q = query(collection(db, PUBLIC_AVAILABILITY_COL));
    return onSnapshot(q, (snapshot) => {
      const list: PublicAvailabilitySlot[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PublicAvailabilitySlot);
      });
      onUpdate(list);
    }, (err) => {
      console.warn('[Firebase] Public availability listener warning:', err);
      onUpdate([]);
    });
  } catch (err) {
    console.error('[Firebase] Failed to subscribe to public availability:', err);
    return () => {};
  }
};
