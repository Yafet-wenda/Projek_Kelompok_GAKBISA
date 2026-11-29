package com.gakbisa.backend.controller;

import com.gakbisa.backend.service.LandingStatsService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Statistik publik untuk hero landing page; tidak memuat data pribadi. */
@RestController
@RequestMapping("/api/public")
public class PublicStatsController {

    private final LandingStatsService stats;

    public PublicStatsController(LandingStatsService stats) {
        this.stats = stats;
    }

    @GetMapping("/landing-stats")
    public LandingStatsService.Stats landingStats() {
        return stats.current();
    }
}