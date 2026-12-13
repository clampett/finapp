package com.finapp.javabackend.config;

import java.net.URI;
import java.util.Arrays;
import java.util.Set;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

@Component
@Profile("production")
public class ProductionSecurityGuard implements ApplicationRunner {
    private final Environment env;
    public ProductionSecurityGuard(Environment env) { this.env = env; }
    @Override public void run(ApplicationArguments args) {
        // Failed closed instead of silently shipping classroom credentials or console-delivered codes.
        String password = env.getProperty("spring.datasource.password", "");
        if (password.length() < 16 || Set.of("postgres", "password", "changeme").contains(password.toLowerCase()) || !"true".equals(env.getProperty("finapp.session.secure")) || !"smtp".equals(env.getProperty("finapp.mail.mode")) || env.getProperty("finapp.internal.token", "").length() < 32 || env.getProperty("spring.mail.password", "").isBlank() || env.getProperty("spring.mail.username", "").isBlank() || Boolean.parseBoolean(env.getProperty("finapp.dev.seed-user", "false")) || Arrays.asList(env.getActiveProfiles()).contains("local")) {
            throw new IllegalStateException("Production requires explicit strong credentials, secure cookies, SMTP, an internal service token and disabled local fixtures.");
        }
        String[] origins = env.getProperty("finapp.security.allowed-origins", "").split(",");
        for (String value : origins) {
            URI origin = URI.create(value);
            if (!"https".equals(origin.getScheme()) || origin.getHost() == null || origin.getUserInfo() != null || origin.getQuery() != null || origin.getFragment() != null || (origin.getPath() != null && !origin.getPath().isEmpty())) throw new IllegalStateException("Production origins must be explicit HTTPS origins.");
        }
    }
}
