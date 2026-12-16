package org.telegram.ui;

import static org.telegram.messenger.LocaleController.getString;

import android.text.TextUtils;
import android.util.SparseArray;

import org.telegram.messenger.AndroidUtilities;
import org.telegram.messenger.DialogObject;
import org.telegram.messenger.MessageObject;
import org.telegram.messenger.MessagesController;
import org.telegram.messenger.R;
import org.telegram.messenger.UserConfig;
import org.telegram.tgnet.ConnectionsManager;
import org.telegram.tgnet.TLObject;
import org.telegram.tgnet.TLRPC;
import org.telegram.tgnet.Vector;
import org.telegram.ui.ActionBar.AlertDialog;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;

final class ExtendedSeenDialog {
    private static final int PAGE = 100, MAX_PAGES = 5;
    private final Map<Long, LinkedHashSet<String>> activity = new LinkedHashMap<>();
    private final LinkedHashSet<Integer> notices = new LinkedHashSet<>();
    private final int guid = ConnectionsManager.generateClassGuid();
    private final ChatActivity owner;
    private final MessageObject target;
    private final MessagesController controller;
    private final ConnectionsManager network;
    private final long self;
    private final AlertDialog dialog;
    private int pending;

    ExtendedSeenDialog(ChatActivity owner, MessageObject target) {
        this.owner = owner;
        this.target = target;
        int account = owner.getCurrentAccount();
        controller = MessagesController.getInstance(account);
        network = ConnectionsManager.getInstance(account);
        self = UserConfig.getInstance(account).getClientUserId();
        dialog = new AlertDialog.Builder(owner.getParentActivity(), owner.getResourceProvider())
                .setTitle(getString(R.string.ExtendedSeenBy))
                .setMessage(getString(R.string.Loading))
                .setPositiveButton(getString(R.string.Close), null).create();
    }

    void open(SparseArray<MessageObject> loaded, boolean megagroup, int size) {
        owner.showDialog(dialog, d -> network.cancelRequestsForGuid(guid));
        for (int i = 0; i < loaded.size(); i++) {
            MessageObject item = loaded.valueAt(i);
            if (item.getDialogId() == target.getDialogId() && item.getId() > 0 && !item.deleted) {
                reply(item.messageOwner);
            }
        }
        if (megagroup) {
            replies(0, 1);
        } else {
            notices.add(R.string.ExtendedLocal);
        }
        if (target.hasReactions()) {
            if (target.messageOwner.reactions.can_see_list) {
                reactions(null, 1);
            } else {
                notices.add(R.string.ExtendedNoReactions);
            }
        }
        if (size <= controller.chatReadMarkSizeThreshold &&
                network.getCurrentTime() - target.messageOwner.date < controller.chatReadMarkExpirePeriod) {
            TLRPC.TL_messages_getMessageReadParticipants req = new TLRPC.TL_messages_getMessageReadParticipants();
            req.peer = controller.getInputPeer(target.getDialogId());
            req.msg_id = target.getId();
            request(req, result -> {
                if (result instanceof Vector) {
                    for (Object entry : ((Vector) result).objects) {
                        if (entry instanceof TLRPC.TL_readParticipantDate) {
                            mark(((TLRPC.TL_readParticipantDate) entry).user_id, R.string.ExtendedSeen);
                        } else if (entry instanceof Long) {
                            mark((Long) entry, R.string.ExtendedSeen);
                        }
                    }
                } else {
                    notices.add(R.string.ExtendedNoSeen);
                }
            });
        } else {
            notices.add(R.string.ExtendedNoSeen);
        }
        render();
    }

    private void mark(long id, int label) {
        if (id != 0 && id != self && id != target.getFromChatId()) {
            activity.computeIfAbsent(id, key -> new LinkedHashSet<>()).add(getString(label));
        }
    }

    private void reply(TLRPC.Message m) {
        if (m.action == null && m.reply_to != null && m.reply_to.reply_to_msg_id == target.getId()
                && (m.reply_to.reply_to_peer_id == null ||
                DialogObject.getPeerDialogId(m.reply_to.reply_to_peer_id) == target.getDialogId())) {
            mark(MessageObject.getFromChatId(m), R.string.ExtendedReplied);
        }
    }

    private void replies(int offset, int page) {
        TLRPC.TL_messages_getReplies req = new TLRPC.TL_messages_getReplies();
        req.peer = controller.getInputPeer(target.getDialogId());
        req.msg_id = target.getId();
        req.offset_id = offset;
        req.limit = PAGE;
        request(req, result -> {
            if (!(result instanceof TLRPC.messages_Messages)) {
                notices.add(R.string.ExtendedLocal);
                if (page > 1) notices.add(R.string.ExtendedPartial);
                return;
            }
            TLRPC.messages_Messages data = (TLRPC.messages_Messages) result;
            controller.putUsers(data.users, false);
            controller.putChats(data.chats, false);
            int next = Integer.MAX_VALUE;
            for (TLRPC.Message m : data.messages) {
                reply(m);
                next = Math.min(next, m.id);
            }
            if (data.messages.size() >= PAGE) {
                if (page < MAX_PAGES && next > 0 && (offset == 0 || next < offset)) {
                    replies(next, page + 1);
                } else {
                    notices.add(R.string.ExtendedPartial);
                }
            }
        });
    }

    private void reactions(String offset, int page) {
        TLRPC.TL_messages_getMessageReactionsList req = new TLRPC.TL_messages_getMessageReactionsList();
        req.peer = controller.getInputPeer(target.getDialogId());
        req.id = target.getId();
        req.limit = PAGE;
        if (offset != null) {
            req.flags |= 2;
            req.offset = offset;
        }
        request(req, result -> {
            if (!(result instanceof TLRPC.TL_messages_messageReactionsList)) {
                notices.add(page == 1 ? R.string.ExtendedNoReactions : R.string.ExtendedPartial);
                return;
            }
            TLRPC.TL_messages_messageReactionsList data = (TLRPC.TL_messages_messageReactionsList) result;
            controller.putUsers(data.users, false);
            controller.putChats(data.chats, false);
            for (TLRPC.MessagePeerReaction reaction : data.reactions) {
                mark(DialogObject.getPeerDialogId(reaction.peer_id), R.string.ExtendedReacted);
            }
            if (!TextUtils.isEmpty(data.next_offset)) {
                if (page < MAX_PAGES && !data.next_offset.equals(offset)) {
                    reactions(data.next_offset, page + 1);
                } else {
                    notices.add(R.string.ExtendedPartial);
                }
            }
        });
    }

    private interface ResultHandler {
        void accept(TLObject result);
    }

    private void request(TLObject req, ResultHandler handler) {
        pending++;
        int id = network.sendRequest(req, (result, error) -> AndroidUtilities.runOnUIThread(() -> {
            if (!dialog.isShowing()) return;
            pending--;
            handler.accept(result);
            render();
        }));
        network.bindRequestToGuid(id, guid);
    }

    private void render() {
        StringBuilder text = new StringBuilder();
        for (int notice : notices) text.append(getString(notice)).append("\n\n");
        if (pending > 0) text.append(getString(R.string.Loading)).append("\n\n");
        else if (activity.isEmpty()) text.append(getString(R.string.ExtendedEmpty));
        for (Map.Entry<Long, LinkedHashSet<String>> entry : activity.entrySet()) {
            long id = entry.getKey();
            TLObject peer = id > 0 ? controller.getUser(id) : controller.getChat(-id);
            String name = peer == null ? null : DialogObject.getDialogTitle(peer);
            text.append(TextUtils.isEmpty(name) ? Long.toString(id) : name).append("  —  ")
                    .append(TextUtils.join(" · ", entry.getValue())).append("\n\n");
        }
        dialog.setMessage(text.toString().trim());
    }
}