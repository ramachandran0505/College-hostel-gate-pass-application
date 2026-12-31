import { HOSTEL_GENDER_POLICIES, type HostelGenderPolicy } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  adminApi,
  ApiClientError,
  type AdminAllocationDto,
  type AdminBlockDto,
  type AdminHostelDto,
  type AdminRoomDto,
  type AdminUserDto,
} from '../../src/api/client';
import {
  ChipButton,
  ConfirmDialog,
  EmptyState,
  FormField,
  LoadingState,
  PrimaryButton,
  ScreenScrollContainer,
  StateBanner,
  SurfaceCard,
} from '../../src/components/ui/Primitives';
import { useChgpsTheme } from '../../src/theme/ThemeContext';
import { SPACING } from '../../src/theme/tokens';

export default function AdminInfrastructureScreen() {
  const { palette } = useChgpsTheme();

  const [tab, setTab] = useState<'HOSTELS' | 'ALLOCATIONS'>('HOSTELS');
  const [hostels, setHostels] = useState<AdminHostelDto[]>([]);
  const [selectedHostelId, setSelectedHostelId] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<AdminBlockDto[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<AdminRoomDto[]>([]);

  const [allocations, setAllocations] = useState<AdminAllocationDto[]>([]);
  const [students, setStudents] = useState<AdminUserDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Hostel Create Modal
  const [showCreateHostel, setShowCreateHostel] = useState(false);
  const [hName, setHName] = useState('');
  const [hCode, setHCode] = useState('');
  const [hGender, setHGender] = useState<HostelGenderPolicy>('BOYS');
  const [hGates, setHGates] = useState('2');

  // Block Create Modal
  const [showCreateBlock, setShowCreateBlock] = useState(false);
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bFloors, setBFloors] = useState('3');

  // Room Create Modal
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [rNumber, setRNumber] = useState('');
  const [rFloor, setRFloor] = useState('1');
  const [rCapacity, setRCapacity] = useState('2');

  // Allocate / Reassign Student Modal
  const [allocMode, setAllocMode] = useState<'ALLOCATE' | 'REASSIGN' | null>(null);
  const [allocStudentId, setAllocStudentId] = useState('');
  const [allocRoomId, setAllocRoomId] = useState('');

  // Confirmation Dialog
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadHierarchy = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [hRes, aRes, sRes] = await Promise.all([
          adminApi.listHostels(),
          adminApi.listAllocations({ page: 1, limit: 50, activeOnly: true }),
          adminApi.listUsers({ page: 1, limit: 100, role: 'STUDENT', status: 'ACTIVE' }),
        ]);
        setHostels(hRes.hostels);
        setAllocations(aRes.data.allocations);
        setStudents(sRes.data.users);
        if (!allocStudentId && sRes.data.users[0]) {
          setAllocStudentId(sRes.data.users[0].id);
        }

        const activeHostelId =
          selectedHostelId && hRes.hostels.some((h) => h.id === selectedHostelId)
            ? selectedHostelId
            : (hRes.hostels[0]?.id ?? null);
        setSelectedHostelId(activeHostelId);

        if (activeHostelId) {
          const bRes = await adminApi.listBlocks(activeHostelId);
          setBlocks(bRes.blocks);
          const activeBlockId =
            selectedBlockId && bRes.blocks.some((b) => b.id === selectedBlockId)
              ? selectedBlockId
              : (bRes.blocks[0]?.id ?? null);
          setSelectedBlockId(activeBlockId);
          if (activeBlockId) {
            const rRes = await adminApi.listRooms(activeBlockId);
            setRooms(rRes.rooms);
            if (!allocRoomId && rRes.rooms[0]) setAllocRoomId(rRes.rooms[0].id);
          } else {
            setRooms([]);
          }
        } else {
          setBlocks([]);
          setRooms([]);
        }
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load infrastructure');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedHostelId, selectedBlockId, allocStudentId, allocRoomId],
  );

  useEffect(() => {
    void loadHierarchy();
  }, [loadHierarchy]);

  const handleSelectHostel = async (hostelId: string) => {
    setSelectedHostelId(hostelId);
    setSelectedBlockId(null);
    const bRes = await adminApi.listBlocks(hostelId);
    setBlocks(bRes.blocks);
    if (bRes.blocks[0]) {
      setSelectedBlockId(bRes.blocks[0].id);
      const rRes = await adminApi.listRooms(bRes.blocks[0].id);
      setRooms(rRes.rooms);
      if (rRes.rooms[0]) setAllocRoomId(rRes.rooms[0].id);
    } else {
      setRooms([]);
    }
  };

  const handleSelectBlock = async (blockId: string) => {
    setSelectedBlockId(blockId);
    const rRes = await adminApi.listRooms(blockId);
    setRooms(rRes.rooms);
    if (rRes.rooms[0]) setAllocRoomId(rRes.rooms[0].id);
  };

  const runMutation = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await loadHierarchy(true);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Operation failed');
    } finally {
      setBusy(false);
      setConfirmState(null);
    }
  };

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadHierarchy(true)} />
      }
    >
      <View style={styles.row}>
        <ChipButton
          label="Hostels & Rooms"
          selected={tab === 'HOSTELS'}
          onPress={() => setTab('HOSTELS')}
          testID="admin-infra-tab-hostels"
        />
        <ChipButton
          label={`Allocations (${allocations.length})`}
          selected={tab === 'ALLOCATIONS'}
          onPress={() => setTab('ALLOCATIONS')}
          testID="admin-infra-tab-allocations"
        />
      </View>

      {notice ? <StateBanner tone="success" message={notice} testID="admin-infra-notice" /> : null}
      {error ? <StateBanner tone="error" message={error} testID="admin-infra-error" /> : null}

      {loading && hostels.length === 0 ? (
        <LoadingState message="Loading hostel infrastructure..." />
      ) : tab === 'HOSTELS' ? (
        <>
          <SurfaceCard>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Hostels</Text>
              <PrimaryButton
                label="+ New Hostel"
                variant="primary"
                onPress={() => setShowCreateHostel(true)}
                testID="admin-new-hostel-btn"
              />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {hostels.map((h) => (
                <ChipButton
                  key={h.id}
                  label={`${h.code}${h.isActive ? '' : ' (Inactive)'}`}
                  selected={selectedHostelId === h.id}
                  onPress={() => void handleSelectHostel(h.id)}
                  testID={`admin-hostel-chip-${h.code}`}
                />
              ))}
            </ScrollView>
            {hostels
              .filter((h) => h.id === selectedHostelId)
              .map((h) => (
                <View key={h.id} style={styles.detailBox}>
                  <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>
                    {h.name} ({h.code}) • {h.genderPolicy}
                  </Text>
                  <Text style={[styles.meta, { color: palette.textSecondary }]}>
                    Occupancy: {h.occupancy?.occupiedBeds ?? 0}/{h.occupancy?.totalCapacity ?? 0}{' '}
                    beds • {h.occupancy?.activeRooms ?? 0} active rooms
                  </Text>
                  {h.isActive ? (
                    <PrimaryButton
                      label="Deactivate Hostel"
                      variant="danger"
                      onPress={() =>
                        setConfirmState({
                          title: `Deactivate ${h.code}?`,
                          message:
                            'Blocked automatically if any active allocations or occupied rooms exist.',
                          onConfirm: () =>
                            runMutation(async () => {
                              await adminApi.updateHostel(h.id, { isActive: false });
                              setNotice(`Hostel ${h.code} deactivated.`);
                            }),
                        })
                      }
                      testID={`admin-deactivate-hostel-${h.code}`}
                    />
                  ) : null}
                </View>
              ))}
          </SurfaceCard>

          {selectedHostelId ? (
            <SurfaceCard>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Blocks</Text>
                <PrimaryButton
                  label="+ New Block"
                  variant="secondary"
                  onPress={() => setShowCreateBlock(true)}
                  testID="admin-new-block-btn"
                />
              </View>
              {blocks.length === 0 ? (
                <Text style={[styles.meta, { color: palette.textSecondary }]}>
                  No blocks in selected hostel.
                </Text>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                >
                  {blocks.map((b) => (
                    <ChipButton
                      key={b.id}
                      label={`Block ${b.code}`}
                      selected={selectedBlockId === b.id}
                      onPress={() => void handleSelectBlock(b.id)}
                      testID={`admin-block-chip-${b.code}`}
                    />
                  ))}
                </ScrollView>
              )}
            </SurfaceCard>
          ) : null}

          {selectedBlockId ? (
            <SurfaceCard>
              <View style={styles.rowBetween}>
                <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Rooms</Text>
                <PrimaryButton
                  label="+ New Room"
                  variant="secondary"
                  onPress={() => setShowCreateRoom(true)}
                  testID="admin-new-room-btn"
                />
              </View>
              {rooms.length === 0 ? (
                <Text style={[styles.meta, { color: palette.textSecondary }]}>
                  No rooms in selected block.
                </Text>
              ) : (
                rooms.map((r) => (
                  <SurfaceCard key={r.id} elevated testID={`admin-room-${r.roomNumber}`}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>
                        Room {r.roomNumber} (Floor {r.floor})
                      </Text>
                      <Text style={[styles.meta, { color: palette.textSecondary }]}>
                        {r.currentOccupancy}/{r.capacity} beds •{' '}
                        {r.isActive ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                    <View style={styles.row}>
                      <View style={{ flex: 1 }}>
                        <PrimaryButton
                          label="+1 Capacity"
                          variant="secondary"
                          onPress={() =>
                            void runMutation(async () => {
                              await adminApi.updateRoom(r.id, { capacity: r.capacity + 1 });
                              setNotice(
                                `Room ${r.roomNumber} capacity raised to ${r.capacity + 1}.`,
                              );
                            })
                          }
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <PrimaryButton
                          label="Deactivate"
                          variant="danger"
                          onPress={() =>
                            setConfirmState({
                              title: `Deactivate Room ${r.roomNumber}?`,
                              message:
                                'Fails with 409 DEACTIVATION_BLOCKED if room currently holds students.',
                              onConfirm: () =>
                                runMutation(async () => {
                                  await adminApi.updateRoom(r.id, { isActive: false });
                                  setNotice(`Room ${r.roomNumber} deactivated.`);
                                }),
                            })
                          }
                          testID={`admin-deactivate-room-${r.roomNumber}`}
                        />
                      </View>
                    </View>
                  </SurfaceCard>
                ))
              )}
            </SurfaceCard>
          ) : null}
        </>
      ) : (
        <>
          <SurfaceCard>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Room Allocations &amp; Reassignment
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Requires Replica Set ACID transaction; blocked while student is CHECKED_OUT or
              OVERDUE.
            </Text>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Allocate Student"
                  variant="primary"
                  onPress={() => setAllocMode('ALLOCATE')}
                  testID="admin-open-allocate-btn"
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Reassign Room"
                  variant="secondary"
                  onPress={() => setAllocMode('REASSIGN')}
                  testID="admin-open-reassign-btn"
                />
              </View>
            </View>
          </SurfaceCard>

          {allocations.length === 0 ? (
            <EmptyState
              icon="bed-outline"
              title="No Active Allocations"
              description="Allocate students to active hostel rooms above."
            />
          ) : (
            allocations.map((alloc) => (
              <SurfaceCard key={alloc.id} testID={`admin-alloc-${alloc.studentRollNumber}`}>
                <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>
                  {alloc.studentName} ({alloc.studentRollNumber})
                </Text>
                <Text style={[styles.meta, { color: palette.textSecondary }]}>
                  {alloc.hostelCode} • Block {alloc.blockCode}, Room {alloc.roomNumber}
                </Text>
                <PrimaryButton
                  label="Release Allocation"
                  variant="danger"
                  onPress={() =>
                    setConfirmState({
                      title: `Release ${alloc.studentRollNumber} from Room ${alloc.roomNumber}?`,
                      message:
                        'Preserves historical record and decrements room occupancy atomically. Blocked if student is outside campus.',
                      onConfirm: () =>
                        runMutation(async () => {
                          await adminApi.releaseAllocation(alloc.id);
                          setNotice(`Released allocation for ${alloc.studentRollNumber}.`);
                        }),
                    })
                  }
                  testID={`admin-release-alloc-${alloc.studentRollNumber}`}
                />
              </SurfaceCard>
            ))
          )}
        </>
      )}

      {/* Create Hostel Modal */}
      <Modal
        visible={showCreateHostel}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateHostel(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Create Hostel</Text>
            <FormField
              label="Hostel Name"
              value={hName}
              onChangeText={setHName}
              placeholder="e.g. Ramanujan Hall"
              testID="admin-hostel-name-input"
            />
            <FormField
              label="Code"
              value={hCode}
              onChangeText={(t) => setHCode(t.toUpperCase())}
              placeholder="e.g. RH1"
              testID="admin-hostel-code-input"
            />
            <FormField
              label="Gate Count"
              value={hGates}
              onChangeText={setHGates}
              keyboardType="numeric"
            />
            <View style={styles.row}>
              {HOSTEL_GENDER_POLICIES.map((g) => (
                <ChipButton
                  key={g}
                  label={g}
                  selected={hGender === g}
                  onPress={() => setHGender(g)}
                />
              ))}
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setShowCreateHostel(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Create"
                  loading={busy}
                  onPress={() =>
                    void runMutation(async () => {
                      await adminApi.createHostel({
                        name: hName.trim(),
                        code: hCode.trim().toUpperCase(),
                        genderPolicy: hGender,
                        gateCount: Math.max(1, Number(hGates) || 1),
                      });
                      setShowCreateHostel(false);
                      setHName('');
                      setHCode('');
                      setNotice('Hostel created.');
                    })
                  }
                  testID="admin-create-hostel-submit"
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Block Modal */}
      <Modal
        visible={showCreateBlock}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateBlock(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Create Block</Text>
            <FormField
              label="Block Name"
              value={bName}
              onChangeText={setBName}
              placeholder="Block B"
            />
            <FormField
              label="Block Code"
              value={bCode}
              onChangeText={(t) => setBCode(t.toUpperCase())}
              placeholder="B"
            />
            <FormField
              label="Floors"
              value={bFloors}
              onChangeText={setBFloors}
              keyboardType="numeric"
            />
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setShowCreateBlock(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Create"
                  loading={busy}
                  onPress={() =>
                    void runMutation(async () => {
                      if (!selectedHostelId) return;
                      await adminApi.createBlock(selectedHostelId, {
                        name: bName.trim(),
                        code: bCode.trim().toUpperCase(),
                        floors: Math.max(1, Number(bFloors) || 1),
                      });
                      setShowCreateBlock(false);
                      setBName('');
                      setBCode('');
                      setNotice('Block created.');
                    })
                  }
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Room Modal */}
      <Modal
        visible={showCreateRoom}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateRoom(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Create Room</Text>
            <FormField
              label="Room Number"
              value={rNumber}
              onChangeText={setRNumber}
              placeholder="103"
            />
            <FormField
              label="Floor"
              value={rFloor}
              onChangeText={setRFloor}
              keyboardType="numeric"
            />
            <FormField
              label="Bed Capacity"
              value={rCapacity}
              onChangeText={setRCapacity}
              keyboardType="numeric"
            />
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setShowCreateRoom(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Create"
                  loading={busy}
                  onPress={() =>
                    void runMutation(async () => {
                      if (!selectedBlockId) return;
                      await adminApi.createRoom(selectedBlockId, {
                        roomNumber: rNumber.trim(),
                        floor: Math.max(0, Number(rFloor) || 0),
                        capacity: Math.max(1, Number(rCapacity) || 1),
                      });
                      setShowCreateRoom(false);
                      setRNumber('');
                      setNotice('Room created.');
                    })
                  }
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Allocate / Reassign Student Modal */}
      <Modal
        visible={Boolean(allocMode)}
        transparent
        animationType="fade"
        onRequestClose={() => setAllocMode(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              {allocMode === 'ALLOCATE' ? 'Allocate Student to Room' : 'Reassign Student Room'}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>Select Student:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {students.map((s) => (
                <ChipButton
                  key={s.id}
                  label={s.institutionalId}
                  selected={allocStudentId === s.id}
                  onPress={() => setAllocStudentId(s.id)}
                />
              ))}
            </ScrollView>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              Select Room (inside selected Block):
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {rooms
                .filter((r) => r.isActive)
                .map((r) => (
                  <ChipButton
                    key={r.id}
                    label={`${r.roomNumber} (${r.currentOccupancy}/${r.capacity})`}
                    selected={allocRoomId === r.id}
                    onPress={() => setAllocRoomId(r.id)}
                  />
                ))}
            </ScrollView>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setAllocMode(null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Confirm"
                  variant="approved"
                  loading={busy}
                  onPress={() =>
                    void runMutation(async () => {
                      if (
                        !allocStudentId ||
                        !selectedHostelId ||
                        !selectedBlockId ||
                        !allocRoomId
                      ) {
                        throw new Error('Select student, hostel, block, and room');
                      }
                      const payload = {
                        studentId: allocStudentId,
                        hostelId: selectedHostelId,
                        blockId: selectedBlockId,
                        roomId: allocRoomId,
                      };
                      if (allocMode === 'ALLOCATE') {
                        await adminApi.allocateStudent(payload);
                        setNotice('Student allocated successfully.');
                      } else {
                        await adminApi.reassignStudent(payload);
                        setNotice('Student reassigned successfully.');
                      }
                      setAllocMode(null);
                    })
                  }
                  testID="admin-alloc-confirm-btn"
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState) void confirmState.onConfirm();
        }}
      />
    </ScreenScrollContainer>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  chips: { gap: SPACING.sm, paddingVertical: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '800', flexShrink: 1 },
  itemTitle: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  meta: { fontSize: 12, lineHeight: 18 },
  detailBox: { gap: SPACING.xs, marginTop: SPACING.xs },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalBox: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 16,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
});
