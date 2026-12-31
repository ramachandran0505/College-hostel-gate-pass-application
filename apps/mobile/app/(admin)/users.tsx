import { USER_ROLES, USER_STATUSES, type UserRole, type UserStatus } from '@chgps/shared';
import { useCallback, useEffect, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  adminApi,
  ApiClientError,
  type AdminHostelDto,
  type AdminUserDto,
  type AdminWardenAssignmentDto,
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

export default function AdminUsersScreen() {
  const { palette } = useChgpsTheme();

  const [roleFilter, setRoleFilter] = useState<UserRole | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [assignments, setAssignments] = useState<AdminWardenAssignmentDto[]>([]);
  const [hostels, setHostels] = useState<AdminHostelDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Provision User Modal
  const [showProvision, setShowProvision] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('STUDENT');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newInstId, setNewInstId] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEcName, setNewEcName] = useState('');
  const [newEcPhone, setNewEcPhone] = useState('');
  const [newTempPass, setNewTempPass] = useState('');

  // Assign Warden Modal
  const [showAssignWarden, setShowAssignWarden] = useState(false);
  const [assignWardenId, setAssignWardenId] = useState('');
  const [assignHostelId, setAssignHostelId] = useState('');

  // Edit User Status/Role Confirm
  const [editTarget, setEditTarget] = useState<AdminUserDto | null>(null);
  const [nextStatus, setNextStatus] = useState<UserStatus>('ACTIVE');
  const [nextRole, setNextRole] = useState<UserRole>('STUDENT');
  const [confirmUnassign, setConfirmUnassign] = useState<AdminWardenAssignmentDto | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [uRes, aRes, hRes] = await Promise.all([
          adminApi.listUsers({
            page: 1,
            limit: 60,
            role: roleFilter === 'ALL' ? undefined : roleFilter,
            query: searchQuery.trim() || undefined,
          }),
          adminApi.listWardenAssignments(),
          adminApi.listHostels(),
        ]);
        setUsers(uRes.data.users);
        setAssignments(aRes.assignments);
        setHostels(hRes.hostels);
        if (!assignHostelId && hRes.hostels[0]) setAssignHostelId(hRes.hostels[0].id);
        const firstWarden = uRes.data.users.find((u) => u.role === 'WARDEN');
        if (!assignWardenId && firstWarden) setAssignWardenId(firstWarden.id);
      } catch (err: unknown) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load directory');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [roleFilter, searchQuery, assignHostelId, assignWardenId],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleProvision = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminApi.createUser({
        role: newRole,
        fullName: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        institutionalId: newInstId.trim().toUpperCase(),
        phone: newPhone.trim(),
        ...(newRole === 'STUDENT'
          ? {
              emergencyContactName: newEcName.trim(),
              emergencyContactPhone: newEcPhone.trim(),
            }
          : {}),
        password: newTempPass,
        mustChangePassword: true,
        status: 'ACTIVE',
      });
      setShowProvision(false);
      setNewName('');
      setNewEmail('');
      setNewInstId('');
      setNewPhone('');
      setNewEcName('');
      setNewEcPhone('');
      setNewTempPass('');
      setNotice('Account provisioned with temporary forced-change password.');
      await loadData(true);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to provision user');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUserUpdate = async () => {
    if (!editTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await adminApi.updateUser(editTarget.id, { status: nextStatus, role: nextRole });
      setNotice(`Updated ${editTarget.institutionalId} (${nextRole}, ${nextStatus}).`);
      setEditTarget(null);
      await loadData(true);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update account');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignWarden = async () => {
    if (!assignWardenId || !assignHostelId) return;
    setBusy(true);
    setError(null);
    try {
      await adminApi.assignWarden({
        wardenId: assignWardenId,
        hostelId: assignHostelId,
        isPrimary: true,
      });
      setShowAssignWarden(false);
      setNotice('Warden assigned to hostel.');
      await loadData(true);
    } catch (err: unknown) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to assign warden');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenScrollContainer
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void loadData(true)} />
      }
    >
      <SurfaceCard>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
            Users &amp; Account Provisioning
          </Text>
          <PrimaryButton
            label="+ Provision"
            onPress={() => setShowProvision(true)}
            testID="admin-provision-user-btn"
          />
        </View>
        <FormField
          label="Search Directory"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Name, email, or institutional ID..."
          testID="admin-user-search-input"
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <ChipButton
            label="ALL"
            selected={roleFilter === 'ALL'}
            onPress={() => setRoleFilter('ALL')}
          />
          {USER_ROLES.map((r) => (
            <ChipButton
              key={r}
              label={r}
              selected={roleFilter === r}
              onPress={() => setRoleFilter(r)}
            />
          ))}
        </ScrollView>
      </SurfaceCard>

      {notice ? <StateBanner tone="success" message={notice} testID="admin-users-notice" /> : null}
      {error ? <StateBanner tone="error" message={error} testID="admin-users-error" /> : null}

      <SurfaceCard>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
            Active Warden Assignments ({assignments.length})
          </Text>
          <PrimaryButton
            label="+ Assign Warden"
            variant="secondary"
            onPress={() => setShowAssignWarden(true)}
            testID="admin-assign-warden-btn"
          />
        </View>
        {assignments.map((a) => (
          <View key={a.id} style={styles.rowBetween}>
            <Text style={[styles.meta, { color: palette.textPrimary, flex: 1 }]}>
              Warden {a.wardenId.slice(-6)} → {a.hostelCode} {a.isPrimary ? '(Primary)' : ''}
            </Text>
            <PrimaryButton
              label="Unassign"
              variant="danger"
              onPress={() => setConfirmUnassign(a)}
            />
          </View>
        ))}
      </SurfaceCard>

      {loading && users.length === 0 ? (
        <LoadingState message="Loading provisioned directory..." />
      ) : users.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No Users Found"
          description="Provision new accounts or adjust directory search filters."
        />
      ) : (
        users.map((u) => (
          <SurfaceCard key={u.id} testID={`admin-user-card-${u.institutionalId}`}>
            <View style={styles.rowBetween}>
              <Text style={[styles.itemTitle, { color: palette.textPrimary }]}>
                {u.fullName} ({u.institutionalId})
              </Text>
              <Text
                style={[
                  styles.statusTag,
                  {
                    color: u.status === 'ACTIVE' ? palette.statusApproved : palette.statusDanger,
                  },
                ]}
              >
                {u.role} • {u.status}
              </Text>
            </View>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>
              {u.email} • {u.phone}
            </Text>
            <PrimaryButton
              label="Manage Status / Role"
              variant="secondary"
              onPress={() => {
                setEditTarget(u);
                setNextStatus(u.status);
                setNextRole(u.role);
              }}
              testID={`admin-edit-user-${u.institutionalId}`}
            />
          </SurfaceCard>
        ))
      )}

      {/* Provision User Modal */}
      <Modal
        visible={showProvision}
        transparent
        animationType="fade"
        onRequestClose={() => setShowProvision(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View
              style={[
                styles.modalBox,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
                Provision Institutional Account
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {USER_ROLES.map((r) => (
                  <ChipButton
                    key={r}
                    label={r}
                    selected={newRole === r}
                    onPress={() => setNewRole(r)}
                  />
                ))}
              </ScrollView>
              <FormField
                label="Full Name"
                value={newName}
                onChangeText={setNewName}
                placeholder="Arun Kumar"
                testID="prov-name-input"
              />
              <FormField
                label="Email"
                value={newEmail}
                onChangeText={setNewEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="arun@example.edu"
                testID="prov-email-input"
              />
              <FormField
                label="Institutional ID"
                value={newInstId}
                onChangeText={(t) => setNewInstId(t.toUpperCase())}
                placeholder="MCA2601"
                testID="prov-id-input"
              />
              <FormField
                label="Phone"
                value={newPhone}
                onChangeText={setNewPhone}
                keyboardType="phone-pad"
                placeholder="+919876543210"
                testID="prov-phone-input"
              />
              {newRole === 'STUDENT' ? (
                <>
                  <FormField
                    label="Emergency Contact Name"
                    value={newEcName}
                    onChangeText={setNewEcName}
                    placeholder="Guardian Name"
                    testID="prov-ec-name-input"
                  />
                  <FormField
                    label="Emergency Contact Phone"
                    value={newEcPhone}
                    onChangeText={setNewEcPhone}
                    keyboardType="phone-pad"
                    placeholder="+919876543211"
                    testID="prov-ec-phone-input"
                  />
                </>
              ) : null}
              <FormField
                label="Initial Temporary Password"
                value={newTempPass}
                onChangeText={setNewTempPass}
                secureTextEntry
                placeholder="Min 8 chars, upper, lower, digit"
                testID="prov-pass-input"
              />
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    label="Cancel"
                    variant="secondary"
                    onPress={() => setShowProvision(false)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    label="Provision"
                    loading={busy}
                    onPress={() => void handleProvision()}
                    testID="prov-submit-btn"
                  />
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Edit User Role / Status Modal */}
      <Modal
        visible={Boolean(editTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Update {editTarget?.institutionalId}
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>Account Status:</Text>
            <View style={styles.row}>
              {USER_STATUSES.map((st) => (
                <ChipButton
                  key={st}
                  label={st}
                  selected={nextStatus === st}
                  tone={st === 'ACTIVE' ? 'approved' : 'danger'}
                  onPress={() => setNextStatus(st)}
                />
              ))}
            </View>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>Role:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {USER_ROLES.map((r) => (
                <ChipButton
                  key={r}
                  label={r}
                  selected={nextRole === r}
                  onPress={() => setNextRole(r)}
                />
              ))}
            </ScrollView>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setEditTarget(null)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Apply Update"
                  variant={nextStatus !== 'ACTIVE' ? 'danger' : 'primary'}
                  loading={busy}
                  onPress={() => void handleSaveUserUpdate()}
                  testID="admin-edit-user-confirm"
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Warden Modal */}
      <Modal
        visible={showAssignWarden}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAssignWarden(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Assign Warden to Hostel
            </Text>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>Warden:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {users
                .filter((u) => u.role === 'WARDEN' && u.status === 'ACTIVE')
                .map((w) => (
                  <ChipButton
                    key={w.id}
                    label={w.institutionalId}
                    selected={assignWardenId === w.id}
                    onPress={() => setAssignWardenId(w.id)}
                  />
                ))}
            </ScrollView>
            <Text style={[styles.meta, { color: palette.textSecondary }]}>Hostel:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {hostels
                .filter((h) => h.isActive)
                .map((h) => (
                  <ChipButton
                    key={h.id}
                    label={h.code}
                    selected={assignHostelId === h.id}
                    onPress={() => setAssignHostelId(h.id)}
                  />
                ))}
            </ScrollView>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setShowAssignWarden(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Assign"
                  variant="approved"
                  loading={busy}
                  onPress={() => void handleAssignWarden()}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={Boolean(confirmUnassign)}
        title={`Unassign Warden from ${confirmUnassign?.hostelCode}?`}
        message="Soft-deactivates this hostel scope assignment immediately while preserving historical records."
        busy={busy}
        onCancel={() => setConfirmUnassign(null)}
        onConfirm={() => {
          if (!confirmUnassign) return;
          void (async () => {
            setBusy(true);
            try {
              await adminApi.unassignWarden(confirmUnassign.id);
              setNotice('Warden unassigned.');
              setConfirmUnassign(null);
              await loadData(true);
            } catch (err: unknown) {
              setError(err instanceof ApiClientError ? err.message : 'Unable to unassign warden');
              setConfirmUnassign(null);
            } finally {
              setBusy(false);
            }
          })();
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
  sectionTitle: { fontSize: 16, fontWeight: '800', flex: 1, flexShrink: 1 },
  itemTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  statusTag: { fontSize: 12, fontWeight: '800' },
  meta: { fontSize: 12, lineHeight: 18 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  modalScroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  modalBox: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 16,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
});
