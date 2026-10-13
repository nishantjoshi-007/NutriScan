import React, { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ScreenProps } from "../types/navigation";
import peopleService, { PERSON_NAME_MAX_LENGTH, type Person } from "../services/peopleService";
import { logger } from "../utils/logger";
import { makeStyles } from "../theme/ThemeProvider";
import PersonRow from "../components/PersonRow";
import { AppText, Button, Card, ErrorState, IconButton, Input, LoadingState, Notice } from "../components/ui";

interface Loaded {
  people: Person[];
  activeId: string | null;
}

type Phase = { kind: "loading" } | { kind: "error" } | { kind: "ready"; data: Loaded };

async function fetchPeople(): Promise<Loaded> {
  const [people, active] = await Promise.all([peopleService.listPeople(), peopleService.getActivePerson()]);
  return { people, activeId: active?.id ?? null };
}

const useStyles = makeStyles((t) => ({
  // A form sheet sized to its content: no flex: 1 anywhere (src/navigation/sheets.ts, Android notes).
  sheet: { paddingTop: t.spacing.lg, paddingHorizontal: t.spacing.lg, backgroundColor: t.colors.canvas },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: t.spacing.md,
  },
  title: { flex: 1, marginHorizontal: 2 },
  notice: { marginBottom: t.spacing.md },
  form: { paddingHorizontal: 14, paddingBottom: 14, gap: t.spacing.md },
  formDivided: { borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: 14 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  empty: { paddingHorizontal: 14, paddingTop: 14 },
}));

/** Trimmed name, or the key of the message that says what is wrong with it. */
function checkName(name: string): { name: string } | { errorKey: string } {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return { errorKey: "people.nameRequired" };
  if (clean.length > PERSON_NAME_MAX_LENGTH) return { errorKey: "people.nameTooLong" };
  return { name: clean };
}

interface NameFormProps {
  initial: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: (name: string) => void;
  onCancel?: () => void;
  onDelete?: () => void;
  divided?: boolean;
  testID: string;
}

/** Name field with its actions, for adding and renaming a person. */
function NameForm({ initial, confirmLabel, busy, onConfirm, onCancel, onDelete, divided, testID }: NameFormProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const confirm = () => {
    const checked = checkName(name);
    if ("errorKey" in checked) {
      setError(t(checked.errorKey, { max: PERSON_NAME_MAX_LENGTH }));
      return;
    }
    onConfirm(checked.name);
  };
  return (
    <View style={[styles.form, divided && styles.formDivided]} testID={testID}>
      <Input
        label={t("people.nameLabel")}
        placeholder={t("people.namePlaceholder")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          setError(null);
        }}
        maxLength={PERSON_NAME_MAX_LENGTH}
        autoFocus
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={confirm}
        error={error}
        testID={`${testID}-name`}
      />
      <View style={styles.actions}>
        <Button label={confirmLabel} onPress={confirm} loading={busy} size="sm" testID={`${testID}-confirm`} />
        {onDelete ? (
          <Button
            label={t("people.delete")}
            onPress={onDelete}
            variant="danger"
            size="sm"
            disabled={busy}
            testID={`${testID}-delete`}
          />
        ) : null}
        {onCancel ? (
          <Button label={t("common.cancel")} onPress={onCancel} variant="secondary" size="sm" disabled={busy} />
        ) : null}
      </View>
    </View>
  );
}

/**
 * Person switcher, a form sheet (people.html "Person switcher"): tap a person to make them the one
 * the app shows and close; add, rename or delete people. Everything is stored on the phone.
 */
export default function PersonSwitcherScreen({ navigation }: ScreenProps<"PersonSwitcher">) {
  const { t } = useTranslation();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPeople().then(
      (data) => {
        if (!cancelled) setPhase({ kind: "ready", data });
      },
      (e: unknown) => {
        logger.error("Failed to load people:", e);
        if (!cancelled) setPhase({ kind: "error" });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const close = () => navigation.goBack();

  const refresh = async () => {
    setPhase({ kind: "ready", data: await fetchPeople() });
  };

  const choose = async (person: Person, activeId: string | null) => {
    if (person.id === activeId) {
      close();
      return;
    }
    setError(null);
    try {
      await peopleService.setActivePerson(person.id);
      close();
    } catch (e) {
      logger.error("Failed to switch person:", e);
      setError(t("people.switchFailed", { name: person.name }));
    }
  };

  const create = async (name: string) => {
    setBusy(true);
    setError(null);
    try {
      await peopleService.createPerson(name);
      setAdding(false);
      await refresh();
    } catch (e) {
      logger.error("Failed to add a person:", e);
      setError(t("people.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const rename = async (person: Person, name: string) => {
    setBusy(true);
    setError(null);
    try {
      await peopleService.renamePerson(person.id, name);
      setEditingId(null);
      await refresh();
    } catch (e) {
      logger.error("Failed to rename a person:", e);
      setError(t("people.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (person: Person) => {
    Alert.alert(t("people.deleteTitle", { name: person.name }), t("people.deleteBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("people.delete"),
        style: "destructive",
        onPress: async () => {
          setError(null);
          try {
            await peopleService.deletePerson(person.id);
            setEditingId(null);
            await refresh();
          } catch (e) {
            logger.error("Failed to delete a person:", e);
            setError(t("people.deleteFailed", { name: person.name }));
          }
        },
      },
    ]);
  };

  let body: React.ReactNode;
  if (phase.kind === "loading") {
    body = <LoadingState skeleton="rows" rows={2} title={t("people.loading")} />;
  } else if (phase.kind === "error") {
    body = (
      <ErrorState
        inline
        message={t("people.loadError")}
        onRetry={() => {
          setPhase({ kind: "loading" });
          setAttempt((n) => n + 1);
        }}
        onBack={close}
      />
    );
  } else {
    const { people, activeId } = phase.data;
    const showAdd = adding || people.length === 0;
    body = (
      <Card padding="none" testID="people-list">
        {people.length === 0 ? (
          <AppText variant="bodySmall" color="inkMuted" style={styles.empty}>
            {t("people.empty")}
          </AppText>
        ) : null}
        {people.map((person, index) => {
          const active = person.id === activeId;
          const editing = editingId === person.id;
          return (
            <View key={person.id}>
              <PersonRow
                title={person.name}
                subtitle={active ? t("people.active") : undefined}
                trailing="check"
                selected={active}
                divided={index > 0}
                onPress={() => void choose(person, activeId)}
                testID={`person-${person.id}`}
                accessory={
                  <IconButton
                    symbol="pen"
                    variant="plain"
                    accessibilityLabel={t("people.edit", { name: person.name })}
                    onPress={() => {
                      setEditingId(editing ? null : person.id);
                      setAdding(false);
                      setError(null);
                    }}
                    testID={`person-${person.id}-edit`}
                  />
                }
              />
              {editing ? (
                <NameForm
                  initial={person.name}
                  confirmLabel={t("people.rename")}
                  busy={busy}
                  onConfirm={(name) => void rename(person, name)}
                  onCancel={() => setEditingId(null)}
                  onDelete={() => confirmDelete(person)}
                  testID={`person-${person.id}-form`}
                />
              ) : null}
            </View>
          );
        })}
        {showAdd ? (
          <NameForm
            initial=""
            confirmLabel={t("people.addAction")}
            busy={busy}
            onConfirm={(name) => void create(name)}
            onCancel={people.length > 0 ? () => setAdding(false) : undefined}
            divided={people.length > 0}
            testID="person-add-form"
          />
        ) : (
          <PersonRow
            kind="add"
            title={t("people.add")}
            divided={people.length > 0}
            onPress={() => {
              setAdding(true);
              setEditingId(null);
              setError(null);
            }}
            testID="person-add"
          />
        )}
      </Card>
    );
  }

  return (
    <View style={[styles.sheet, { paddingBottom: insets.bottom + 28 }]} testID="person-switcher">
      <View style={styles.head}>
        <AppText variant="section" accessibilityRole="header" style={styles.title}>
          {t("people.title")}
        </AppText>
        <IconButton
          symbol="close"
          variant="surface"
          accessibilityLabel={t("common.close")}
          onPress={close}
          testID="person-switcher-close"
        />
      </View>
      {error ? <Notice tone="danger" message={error} style={styles.notice} testID="people-notice" /> : null}
      {body}
    </View>
  );
}
