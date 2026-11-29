package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.ChatKeyService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/chat/keys")
public class ChatKeyController {
    private final ChatKeyService service;

    public ChatKeyController(ChatKeyService service) { this.service = service; }

    @GetMapping("/me")
    public ChatKeyService.UserKeyDto me() { return service.activeKey(CurrentUser.id()); }

    @PostMapping
    public ChatKeyService.UserKeyDto save(@RequestBody ChatKeyService.KeyRequest body) {
        return service.saveOrRotate(CurrentUser.id(), body);
    }

    @GetMapping("/users")
    public List<ChatKeyService.PublicKeyDto> users(@RequestParam String ids) {
        return service.activeKeysForUsers(CurrentUser.id(), ids);
    }
}
