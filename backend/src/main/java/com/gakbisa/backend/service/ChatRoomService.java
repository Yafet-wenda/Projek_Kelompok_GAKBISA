package com.gakbisa.backend.service;

import com.gakbisa.backend.config.AppExceptions.ForbiddenException;
import com.gakbisa.backend.config.AppExceptions.NotFoundException;
import com.gakbisa.backend.config.AppExceptions.ValidationException;
import com.gakbisa.backend.domain.*;
import com.gakbisa.backend.repository.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class ChatRoomService {

    public record LastMessage(UUID id, String messageType, boolean encrypted, boolean deleted, int payloadBytes, Instant createdAt) {}
    public record RoomDto(UUID id, String name, String avatarPath, String type, String contextType,
                          UUID contextId, int currentKeyVersion, Instant lastMessageAt,
                          LastMessage lastMessage, long unreadCount, boolean muted, boolean studyGroupLinked) {}
    public record MemberDto(UUID userId, String fullName, String role, Instant joinedAt,
                           boolean isMe, boolean hasActiveKey) {}
    public record WrappedKeyRequest(UUID userId, UUID recipientKeyId, String ephemeralPublicKey, String iv, String wrappedKey) {}
    public record RoomKeysRequest(Integer keyVersion, List<WrappedKeyRequest> wrappedKeys) {}
    public record RoomKeyDto(int keyVersion, UUID userId, UUID recipientKeyId,
                             String ephemeralPublicKey, String iv, String wrappedKey, Instant createdAt) {}
    public record CreateDirectRequest(UUID targetUserId) {}
    public record CreateGroupRequest(String name, List<UUID> memberIds) {}
    public record AddMembersRequest(List<UUID> memberIds, List<WrappedKeyRequest> wrappedKeys) {}
    public record RemoveMemberRequest(List<WrappedKeyRequest> wrappedKeys) {}
    public record ContextDto(UUID id, String contextType, UUID contextId) {}

    private final JdbcTemplate jdbc;
    private final ChatRoomRepository rooms;
    private final ChatMemberRepository members;
    private final ChatRoomKeyRepository roomKeys;
    private final UserKeyRepository userKeys;
    private final UserRepository users;
    private final RealtimeEventService realtime;

    public ChatRoomService(JdbcTemplate jdbc, ChatRoomRepository rooms, ChatMemberRepository members,
                           ChatRoomKeyRepository roomKeys, UserKeyRepository userKeys,
                           UserRepository users, RealtimeEventService realtime) {
        this.jdbc = jdbc;
        this.rooms = rooms;
        this.members = members;
        this.roomKeys = roomKeys;
        this.userKeys = userKeys;
        this.users = users;
        this.realtime = realtime;
    }

    @Transactional
    public List<RoomDto> listRooms(UUID userId) {
        // Provision room kontekstual dengan pola direct_key lama agar riwayat lama ikut muncul di Inbox.
        List<UUID> barterIds = jdbc.queryForList(
            "select id from barter_requests where status in ('ACCEPTED','COMPLETED') and (requester_id=? or target_user_id=?)",
            UUID.class, userId, userId);
        for (UUID id : barterIds) resolveContextRoom(userId, "BARTER", id);

        List<UUID> sessionIds = jdbc.queryForList(
            "select s.id from learning_sessions s join barter_requests b on b.id=s.barter_request_id " +
                "where b.status in ('ACCEPTED','COMPLETED') and (b.requester_id=? or b.target_user_id=?)",
            UUID.class, userId, userId);
        for (UUID id : sessionIds) resolveContextRoom(userId, "SESSION", id);

        List<UUID> groupIds = jdbc.queryForList(
            "select gm.group_id from group_members gm join study_groups sg on sg.id=gm.group_id " +
                "where gm.user_id=? and gm.status='ACTIVE' and sg.status='ACTIVE'",
            UUID.class, userId);
        for (UUID id : groupIds) resolveContextRoom(userId, "GROUP", id);

        String sql = """
            select r.id, r.type, r.name, r.avatar_path, r.direct_key, r.study_group_id,
                   r.current_key_version, cm.muted,
                   coalesce(lm.created_at, r.created_at) as last_message_at,
                   lm.id as last_message_id, lm.message_type as last_message_type,
                   lm.encrypted as last_message_encrypted, lm.deleted_at as last_message_deleted,
                   coalesce(length(lm.ciphertext), 0) as last_message_size,
                   (select count(*) from chat_messages unread
                     where unread.room_id=r.id and unread.sender_id<>? and unread.deleted_at is null
                       and unread.created_at > coalesce(cm.last_read_at, '-infinity'::timestamptz)) as unread_count,
                   other.full_name as partner_name
              from chat_members cm
              join chat_rooms r on r.id=cm.room_id
              left join lateral (
                  select id, message_type, encrypted, deleted_at, ciphertext, created_at
                    from chat_messages where room_id=r.id
                   order by created_at desc, id desc limit 1
              ) lm on true
              left join lateral (
                  select u.full_name from chat_members cm2 join users u on u.id=cm2.user_id
                   where cm2.room_id=r.id and cm2.user_id<>? and cm2.left_at is null
                   order by cm2.joined_at limit 1
              ) other on true
             where cm.user_id=? and cm.left_at is null
             order by coalesce(lm.created_at, r.created_at) desc, r.id desc
            """;
        return jdbc.query(sql, (rs, row) -> {
            UUID roomId = rs.getObject("id", UUID.class);
            String directKey = rs.getString("direct_key");
            UUID groupId = rs.getObject("study_group_id", UUID.class);
            String contextType = contextType(directKey, groupId);
            UUID contextId = contextId(directKey, groupId);
            String name = rs.getString("name");
            if (name == null || name.isBlank()) name = Optional.ofNullable(rs.getString("partner_name")).orElse("Chat pribadi");
            UUID messageId = rs.getObject("last_message_id", UUID.class);
            LastMessage last = messageId == null ? null : new LastMessage(messageId,
                rs.getString("last_message_type"), rs.getBoolean("last_message_encrypted"),
                rs.getTimestamp("last_message_deleted") != null, rs.getInt("last_message_size"),
                rs.getTimestamp("last_message_at").toInstant());
            return new RoomDto(roomId, name, rs.getString("avatar_path"), rs.getString("type"), contextType,
                contextId, rs.getInt("current_key_version"), rs.getTimestamp("last_message_at").toInstant(),
                last, rs.getLong("unread_count"), rs.getBoolean("muted"), groupId != null);
        }, userId, userId, userId);
    }

    @Transactional(readOnly = true)
    public long unreadCount(UUID userId) {
        Long count = jdbc.queryForObject("""
            select coalesce(sum((select count(*) from chat_messages m where m.room_id=cm.room_id
              and m.sender_id<>cm.user_id and m.deleted_at is null
              and m.created_at>coalesce(cm.last_read_at,'-infinity'::timestamptz))),0)
              from chat_members cm where cm.user_id=? and cm.left_at is null
            """, Long.class, userId);
        return count == null ? 0 : count;
    }

    @Transactional
    public RoomDto createDirect(UUID userId, UUID targetUserId) {
        if (targetUserId == null || targetUserId.equals(userId)) throw new ValidationException("Pilih pengguna lain untuk chat pribadi");
        requireActiveUser(userId);
        requireActiveUser(targetUserId);
        String directKey = ChatRoom.directKeyOf(userId, targetUserId);
        jdbc.query("insert into chat_rooms(type,direct_key,created_by,current_key_version) values ('PRIVATE',?,?,1) " +
                "on conflict(direct_key) do nothing returning id", (rs, n) -> rs.getObject(1, UUID.class), directKey, userId)
            .stream().findFirst();
        UUID roomId = jdbc.queryForObject("select id from chat_rooms where direct_key=?", UUID.class, directKey);
        ChatRoom room = rooms.findById(roomId).orElseThrow(() -> new NotFoundException("Ruang chat tidak ditemukan"));
        ensureMember(room, userId, ChatMemberRole.MEMBER);
        ensureMember(room, targetUserId, ChatMemberRole.MEMBER);
        long count = members.findByRoom_IdAndLeftAtIsNull(roomId).size();
        if (count != 2) throw new ValidationException("Ruang pribadi harus memiliki tepat dua anggota aktif");
        return roomById(userId, roomId);
    }

    @Transactional
    public RoomDto createGroup(UUID userId, CreateGroupRequest request) {
        if (request == null || request.name() == null || request.name().isBlank()) throw new ValidationException("Nama grup chat wajib diisi");
        String name = request.name().trim();
        if (name.length() > 120) throw new ValidationException("Nama grup maksimal 120 karakter");
        LinkedHashSet<UUID> ids = new LinkedHashSet<>();
        ids.add(userId);
        if (request.memberIds() != null) ids.addAll(request.memberIds());
        if (ids.size() > 50) throw new ValidationException("Maksimal 50 anggota dalam grup chat");
        ids.forEach(this::requireActiveUser);
        UUID roomId = jdbc.queryForObject("insert into chat_rooms(type,name,created_by,current_key_version) " +
            "values ('GROUP',?,?,1) returning id", UUID.class, name, userId);
        ChatRoom room = rooms.findById(roomId).orElseThrow(() -> new NotFoundException("Ruang chat tidak ditemukan"));
        for (UUID id : ids) ensureMember(room, id, id.equals(userId) ? ChatMemberRole.OWNER : ChatMemberRole.MEMBER);
        return roomById(userId, roomId);
    }

    @Transactional
    public RoomDto resolveContextRoom(UUID userId, String contextType, UUID contextId) {
        if (contextId == null || contextType == null) throw new ValidationException("Tipe dan ID konteks wajib diisi");
        String type = contextType.trim().toUpperCase(Locale.ROOT);
        if (type.equals("DIRECT")) return createDirect(userId, contextId);
        if (type.equals("BARTER")) {
            List<UUID> parties = jdbc.query("select requester_id,target_user_id from barter_requests " +
                "where id=? and status in ('ACCEPTED','COMPLETED')", (rs, n) -> List.of(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)), contextId)
                .stream().findFirst().orElseThrow(() -> new NotFoundException("Barter belum aktif atau tidak ditemukan"));
            if (!parties.contains(userId)) throw new ForbiddenException("Ruang chat hanya untuk peserta barter");
            return ensurePrivateContextRoom(userId, "barter:" + contextId, parties, contextType, contextId);
        }
        if (type.equals("SESSION")) {
            List<UUID> parties = jdbc.query("select b.requester_id,b.target_user_id from learning_sessions s " +
                "join barter_requests b on b.id=s.barter_request_id where s.id=?", (rs, n) -> List.of(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)), contextId)
                .stream().findFirst().orElseThrow(() -> new NotFoundException("Sesi barter tidak ditemukan"));
            if (!parties.contains(userId)) throw new ForbiddenException("Ruang chat hanya untuk peserta sesi");
            return ensurePrivateContextRoom(userId, "session:" + contextId, parties, contextType, contextId);
        }
        if (type.equals("GROUP")) {
            String state = jdbc.query("select status from study_groups where id=?", rs -> rs.next() ? rs.getString(1) : null, contextId);
            Integer active = jdbc.queryForObject("select count(*) from group_members where group_id=? and user_id=? and status='ACTIVE'", Integer.class, contextId, userId);
            if (!"ACTIVE".equals(state) || active == null || active == 0) throw new ForbiddenException("Chat hanya dapat dibuka anggota kelompok aktif");
            String name = jdbc.queryForObject("select name from study_groups where id=?", String.class, contextId);
            UUID ownerId = jdbc.queryForObject("select owner_id from study_groups where id=?", UUID.class, contextId);
            List<UUID> existing = jdbc.query("select id from chat_rooms where study_group_id=?", (rs, n) -> rs.getObject(1, UUID.class), contextId);
            UUID roomId;
            if (existing.isEmpty()) {
                roomId = jdbc.queryForObject("insert into chat_rooms(type,name,created_by,study_group_id) values ('GROUP',?,?,?) returning id",
                    UUID.class, name, ownerId, contextId);
            } else roomId = existing.getFirst();
            ChatRoom room = rooms.findById(roomId).orElseThrow(() -> new NotFoundException("Ruang kelompok tidak ditemukan"));
            syncStudyGroupMembers(room, contextId, ownerId);
            ensureActiveMember(room, userId);
            return roomById(userId, roomId);
        }
        throw new ValidationException("contextType harus DIRECT, BARTER, SESSION, atau GROUP");
    }

    private RoomDto ensurePrivateContextRoom(UUID userId, String directKey, List<UUID> parties, String contextType, UUID contextId) {
        UUID creator = parties.getFirst();
        jdbc.query("insert into chat_rooms(type,direct_key,created_by,current_key_version) values ('PRIVATE',?,?,1) " +
                "on conflict(direct_key) do nothing returning id", (rs, n) -> rs.getObject(1, UUID.class), directKey, creator);
        UUID roomId = jdbc.queryForObject("select id from chat_rooms where direct_key=?", UUID.class, directKey);
        ChatRoom room = rooms.findById(roomId).orElseThrow(() -> new NotFoundException("Ruang chat tidak ditemukan"));
        for (UUID party : parties) ensureMember(room, party, ChatMemberRole.MEMBER);
        if (members.findByRoom_IdAndLeftAtIsNull(roomId).size() != 2) throw new ValidationException("Ruang pribadi harus memiliki tepat dua anggota aktif");
        return roomById(userId, roomId);
    }

    @Transactional
    public List<MemberDto> listMembers(UUID userId, UUID roomId) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        if (room.getStudyGroupId() != null) syncStudyGroupMembers(room, room.getStudyGroupId(), room.getCreatedBy().getId());
        return jdbc.query("select cm.user_id,u.full_name,cm.role,cm.joined_at,exists(select 1 from user_keys uk where uk.user_id=cm.user_id and uk.is_active) has_key " +
            "from chat_members cm join users u on u.id=cm.user_id where cm.room_id=? and cm.left_at is null order by case cm.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end,cm.joined_at",
            (rs, n) -> new MemberDto(rs.getObject("user_id", UUID.class), rs.getString("full_name"), rs.getString("role"),
                rs.getTimestamp("joined_at").toInstant(), rs.getObject("user_id", UUID.class).equals(userId), rs.getBoolean("has_key")), roomId);
    }

    @Transactional
    public RoomDto addMembers(UUID userId, UUID roomId, AddMembersRequest request) {
        ChatRoom room = requireGroupManager(userId, roomId);
        if (room.getStudyGroupId() != null) throw new ValidationException("Anggota chat kelompok belajar dikelola dari halaman kelompok");
        if (request == null || request.memberIds() == null || request.memberIds().isEmpty()) throw new ValidationException("Pilih setidaknya satu anggota");
        LinkedHashSet<UUID> additions = new LinkedHashSet<>(request.memberIds());
        additions.remove(userId);
        if (additions.isEmpty() || additions.size() > 49) throw new ValidationException("Daftar anggota baru tidak valid");
        for (UUID id : additions) requireActiveUser(id);
        List<UUID> before = activeMemberIds(roomId);
        for (UUID id : additions) ensureMember(room, id, ChatMemberRole.MEMBER);
        List<UUID> after = activeMemberIds(roomId);
        if (after.equals(before)) return roomById(userId, roomId);
        if (after.size() > 50) throw new ValidationException("Maksimal 50 anggota dalam grup chat");
        int newVersion = incrementKeyVersion(roomId);
        persistWrappedKeys(room, newVersion, after, request.wrappedKeys());
        realtime.publishToRoom(roomId, Map.of("type", "ROOM_KEY_ROTATED", "roomId", roomId, "keyVersion", newVersion));
        return roomById(userId, roomId);
    }

    @Transactional
    public RoomDto removeMember(UUID actorId, UUID roomId, UUID targetId, RemoveMemberRequest request) {
        if (actorId.equals(targetId)) throw new ValidationException("Gunakan pengelolaan anggota untuk mengeluarkan anggota lain; kunci baru harus dibuat oleh anggota yang tetap tinggal");
        ChatRoom room = requireGroupManager(actorId, roomId);
        if (room.getStudyGroupId() != null) throw new ValidationException("Anggota chat kelompok belajar dikelola dari halaman kelompok");
        ChatMember target = members.findByRoom_IdAndUser_Id(roomId, targetId)
            .filter(ChatMember::isActiveMember).orElseThrow(() -> new NotFoundException("Anggota aktif tidak ditemukan"));
        if (target.getRole() == ChatMemberRole.OWNER) throw new ValidationException("Pemilik grup tidak dapat keluar sebelum mengalihkan kepemilikan");
        List<UUID> before = activeMemberIds(roomId);
        if (!before.contains(targetId)) throw new NotFoundException("Anggota aktif tidak ditemukan");
        if (before.size() <= 1) throw new ValidationException("Grup harus menyisakan setidaknya satu anggota aktif");
        jdbc.update("update chat_members set left_at=now() where room_id=? and user_id=? and left_at is null", roomId, targetId);
        List<UUID> after = activeMemberIds(roomId);
        int newVersion = incrementKeyVersion(roomId);
        persistWrappedKeys(room, newVersion, after, request == null ? null : request.wrappedKeys());
        realtime.publishToRoom(roomId, Map.of("type", "ROOM_KEY_ROTATED", "roomId", roomId, "keyVersion", newVersion));
        return roomById(actorId, roomId);
    }

    @Transactional(readOnly = true)
    public List<RoomKeyDto> keysForMe(UUID userId, UUID roomId) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        return roomKeys.findByRoom_IdAndUser_IdOrderByKeyVersionAsc(roomId, userId).stream()
            .map(k -> new RoomKeyDto(k.getKeyVersion(), userId, k.getRecipientKey().getId(),
                k.getEphemeralPublicKey(), k.getIv(), k.getWrappedKey(), k.getCreatedAt())).toList();
    }

    @Transactional
    public List<RoomKeyDto> saveRoomKeys(UUID userId, UUID roomId, RoomKeysRequest request) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        if (request == null || request.keyVersion() == null || request.keyVersion() != room.getCurrentKeyVersion()) {
            throw new ValidationException("Versi kunci harus sama dengan versi ruang saat ini");
        }
        if (roomKeys.existsByRoom_IdAndKeyVersion(roomId, request.keyVersion())) {
            throw new ValidationException("Kunci untuk versi ruang ini sudah tersimpan; ambil kunci milikmu dari server");
        }
        List<UUID> activeIds = activeMemberIds(roomId);
        persistWrappedKeys(room, request.keyVersion(), activeIds, request.wrappedKeys());
        realtime.publishToRoom(roomId, Map.of("type", "ROOM_KEYS_UPDATED", "roomId", roomId, "keyVersion", request.keyVersion()));
        return keysForMe(userId, roomId);
    }

    @Transactional
    public void markRead(UUID userId, UUID roomId) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        jdbc.update("update chat_members set last_read_at=now() where room_id=? and user_id=? and left_at is null", roomId, userId);
        realtime.publishToRoom(roomId, Map.of("type", "ROOM_READ", "roomId", roomId, "userId", userId));
    }

    @Transactional
    public RoomDto setMuted(UUID userId, UUID roomId, boolean muted) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        jdbc.update("update chat_members set muted=? where room_id=? and user_id=? and left_at is null", muted, roomId, userId);
        return roomById(userId, roomId);
    }

    /** Dipanggil dalam transaksi perubahan keanggotaan study group agar anggota yang keluar tidak memegang kunci versi aktif. */
    @Transactional
    public void rotateStudyGroupAfterMembershipChange(UUID studyGroupId, List<WrappedKeyRequest> wrappedKeys) {
        ChatRoom room = rooms.findByStudyGroupId(studyGroupId).orElse(null);
        if (room == null) return;
        UUID ownerId = jdbc.queryForObject("select owner_id from study_groups where id=?", UUID.class, studyGroupId);
        syncStudyGroupMembers(room, studyGroupId, ownerId);
        List<UUID> activeIds = activeMemberIds(room.getId());
        if (activeIds.isEmpty()) throw new ValidationException("Kelompok chat harus menyisakan setidaknya satu anggota aktif");
        int version = incrementKeyVersion(room.getId());
        persistWrappedKeys(room, version, activeIds, wrappedKeys);
        realtime.publishToRoom(room.getId(), Map.of("type", "ROOM_KEY_ROTATED", "roomId", room.getId(), "keyVersion", version));
    }

    /** Saat anggota keluar, pembentuk kunci harus salah satu anggota yang masih tinggal. */
    @Transactional
    public void advanceStudyGroupKeyAfterExit(UUID studyGroupId) {
        ChatRoom room = rooms.findByStudyGroupId(studyGroupId).orElse(null);
        if (room == null) return;
        UUID ownerId = jdbc.queryForObject("select owner_id from study_groups where id=?", UUID.class, studyGroupId);
        syncStudyGroupMembers(room, studyGroupId, ownerId);
        if (activeMemberIds(room.getId()).isEmpty()) throw new ValidationException("Kelompok chat harus menyisakan setidaknya satu anggota aktif");
        int version = incrementKeyVersion(room.getId());
        realtime.publishToRoom(room.getId(), Map.of("type", "ROOM_KEY_ROTATED", "roomId", room.getId(), "keyVersion", version));
    }

    public ChatRoom requireRoom(UUID roomId) {
        return rooms.findById(roomId).orElseThrow(() -> new NotFoundException("Ruang chat tidak ditemukan"));
    }

    @Transactional(readOnly = true)
    public RoomDto getRoom(UUID userId, UUID roomId) {
        ChatRoom room = requireRoom(roomId);
        ensureActiveMember(room, userId);
        return roomById(userId, roomId);
    }

    public void ensureActiveMember(ChatRoom room, UUID userId) {
        if (room.getStudyGroupId() != null) {
            Integer active = jdbc.queryForObject("select count(*) from study_groups g join group_members gm on gm.group_id=g.id " +
                "where g.id=? and g.status='ACTIVE' and gm.user_id=? and gm.status='ACTIVE'", Integer.class, room.getStudyGroupId(), userId);
            if (active == null || active == 0) throw new ForbiddenException("Chat hanya dapat dibuka anggota kelompok aktif");
            ensureMember(room, userId, room.getCreatedBy().getId().equals(userId) ? ChatMemberRole.OWNER : ChatMemberRole.MEMBER);
        }
        if (!members.existsByRoom_IdAndUser_IdAndLeftAtIsNull(room.getId(), userId)) throw new ForbiddenException("Kamu bukan anggota aktif ruang chat ini");
    }

    private RoomDto roomById(UUID userId, UUID roomId) {
        return listOneRoom(userId, roomId);
    }

    private RoomDto listOneRoom(UUID userId, UUID roomId) {
        List<RoomDto> result = jdbc.query("""
            select r.id,r.type,r.name,r.avatar_path,r.direct_key,r.study_group_id,r.current_key_version,cm.muted,
                   coalesce(lm.created_at,r.created_at) last_message_at,lm.id last_message_id,lm.message_type last_message_type,
                   lm.encrypted last_message_encrypted,lm.deleted_at last_message_deleted,coalesce(length(lm.ciphertext),0) last_message_size,
                   (select count(*) from chat_messages unread where unread.room_id=r.id and unread.sender_id<>?
                    and unread.deleted_at is null and unread.created_at>coalesce(cm.last_read_at,'-infinity'::timestamptz)) unread_count,
                   other.full_name partner_name
              from chat_members cm join chat_rooms r on r.id=cm.room_id
              left join lateral (select id,message_type,encrypted,deleted_at,ciphertext,created_at from chat_messages
                where room_id=r.id order by created_at desc,id desc limit 1) lm on true
              left join lateral (select u.full_name from chat_members cm2 join users u on u.id=cm2.user_id
                where cm2.room_id=r.id and cm2.user_id<>? and cm2.left_at is null order by cm2.joined_at limit 1) other on true
             where cm.room_id=? and cm.user_id=? and cm.left_at is null
            """, (rs, row) -> mapRoomRow(rs), userId, userId, roomId, userId);
        return result.stream().findFirst().orElseThrow(() -> new ForbiddenException("Kamu bukan anggota aktif ruang chat ini"));
    }

    private RoomDto mapRoomRow(java.sql.ResultSet rs) throws java.sql.SQLException {
        UUID roomId = rs.getObject("id", UUID.class);
        String directKey = rs.getString("direct_key");
        UUID groupId = rs.getObject("study_group_id", UUID.class);
        String name = rs.getString("name");
        if (name == null || name.isBlank()) name = Optional.ofNullable(rs.getString("partner_name")).orElse("Chat pribadi");
        UUID messageId = rs.getObject("last_message_id", UUID.class);
        LastMessage last = messageId == null ? null : new LastMessage(messageId, rs.getString("last_message_type"),
            rs.getBoolean("last_message_encrypted"), rs.getTimestamp("last_message_deleted") != null,
            rs.getInt("last_message_size"), rs.getTimestamp("last_message_at").toInstant());
        return new RoomDto(roomId, name, rs.getString("avatar_path"), rs.getString("type"), contextType(directKey, groupId),
            contextId(directKey, groupId), rs.getInt("current_key_version"), rs.getTimestamp("last_message_at").toInstant(),
            last, rs.getLong("unread_count"), rs.getBoolean("muted"), groupId != null);
    }

    private String contextType(String directKey, UUID groupId) {
        if (groupId != null) return "GROUP";
        if (directKey == null) return "GROUP";
        if (directKey.startsWith("barter:")) return "BARTER";
        if (directKey.startsWith("session:")) return "SESSION";
        return "DIRECT";
    }

    private UUID contextId(String directKey, UUID groupId) {
        if (groupId != null) return groupId;
        if (directKey == null || !(directKey.startsWith("barter:") || directKey.startsWith("session:"))) return null;
        try { return UUID.fromString(directKey.substring(directKey.indexOf(':') + 1)); }
        catch (IllegalArgumentException e) { return null; }
    }

    private void ensureMember(ChatRoom room, UUID userId, ChatMemberRole role) {
        ChatMember member = members.findByRoom_IdAndUser_Id(room.getId(), userId).orElse(null);
        if (member == null) {
            User user = users.findById(userId).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
            member = new ChatMember();
            member.setRoom(room);
            member.setUser(user);
            member.setRole(role);
            members.save(member);
        } else if (member.getLeftAt() != null || role == ChatMemberRole.OWNER && member.getRole() != ChatMemberRole.OWNER) {
            member.setLeftAt(null);
            if (role == ChatMemberRole.OWNER) member.setRole(role);
            members.save(member);
        }
    }

    private void syncStudyGroupMembers(ChatRoom room, UUID studyGroupId, UUID ownerId) {
        List<UUID> active = jdbc.queryForList("select user_id from group_members where group_id=? and status='ACTIVE'", UUID.class, studyGroupId);
        for (UUID memberId : active) ensureMember(room, memberId, memberId.equals(ownerId) ? ChatMemberRole.OWNER : ChatMemberRole.MEMBER);
        jdbc.update("update chat_members set left_at=now() where room_id=? and left_at is null and user_id not in " +
            "(select user_id from group_members where group_id=? and status='ACTIVE')", room.getId(), studyGroupId);
    }

    private ChatRoom requireGroupManager(UUID actorId, UUID roomId) {
        ChatRoom room = requireRoom(roomId);
        if (room.getType() != ChatRoomType.GROUP) throw new ValidationException("Pengelolaan anggota hanya berlaku untuk grup chat");
        ChatMember actor = members.findByRoom_IdAndUser_Id(roomId, actorId)
            .filter(ChatMember::isActiveMember).orElseThrow(() -> new ForbiddenException("Kamu bukan anggota aktif grup ini"));
        if (actor.getRole() != ChatMemberRole.OWNER && actor.getRole() != ChatMemberRole.ADMIN) {
            throw new ForbiddenException("Hanya OWNER/ADMIN yang dapat mengelola anggota grup");
        }
        return room;
    }

    private List<UUID> activeMemberIds(UUID roomId) {
        return members.findByRoom_IdAndLeftAtIsNull(roomId).stream().map(m -> m.getUser().getId()).toList();
    }

    private int incrementKeyVersion(UUID roomId) {
        Integer version = jdbc.queryForObject("update chat_rooms set current_key_version=current_key_version+1,updated_at=now() where id=? returning current_key_version",
            Integer.class, roomId);
        if (version == null) throw new NotFoundException("Ruang chat tidak ditemukan");
        return version;
    }

    private void persistWrappedKeys(ChatRoom room, int version, List<UUID> expectedUsers, List<WrappedKeyRequest> request) {
        if (expectedUsers.isEmpty()) return;
        if (request == null || request.size() != expectedUsers.size()) {
            throw new ValidationException("Kunci ruang baru wajib dibungkus untuk seluruh anggota aktif");
        }
        Map<UUID, WrappedKeyRequest> byUser = request.stream().collect(Collectors.toMap(WrappedKeyRequest::userId, x -> x, (a, b) -> a));
        if (byUser.size() != request.size() || !byUser.keySet().equals(new HashSet<>(expectedUsers))) {
            throw new ValidationException("Daftar penerima kunci ruang harus sama dengan anggota aktif");
        }
        for (UUID memberId : expectedUsers) {
            WrappedKeyRequest item = byUser.get(memberId);
            validateWrappedKey(item);
            UserKey recipient = userKeys.findById(item.recipientKeyId())
                .filter(UserKey::isActive).filter(k -> k.getUser().getId().equals(memberId))
                .orElseThrow(() -> new ValidationException("Kunci publik penerima sudah tidak aktif; muat ulang daftar kunci"));
            ChatRoomKey key = new ChatRoomKey();
            key.setRoom(room);
            key.setUser(users.getReferenceById(memberId));
            key.setKeyVersion(version);
            key.setRecipientKey(recipient);
            key.setEphemeralPublicKey(item.ephemeralPublicKey());
            key.setIv(item.iv());
            key.setWrappedKey(item.wrappedKey());
            roomKeys.save(key);
        }
        roomKeys.flush();
    }

    private void validateWrappedKey(WrappedKeyRequest key) {
        if (key == null || key.userId() == null || key.recipientKeyId() == null
            || key.ephemeralPublicKey() == null || key.ephemeralPublicKey().length() > 8192
            || key.iv() == null || key.iv().length() > 128
            || key.wrappedKey() == null || key.wrappedKey().length() > 1024) {
            throw new ValidationException("Data kunci ruang tidak valid");
        }
    }

    private void requireActiveUser(UUID id) {
        User user = users.findById(id).orElseThrow(() -> new NotFoundException("Pengguna tidak ditemukan"));
        if (user.getStatus() != AccountStatus.ACTIVE) throw new ValidationException("Pengguna tidak aktif");
    }
}
