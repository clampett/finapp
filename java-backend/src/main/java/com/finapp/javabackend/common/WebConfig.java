package com.finapp.javabackend.common;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {
    @Value("${finapp.security.allowed-origins:http://localhost:8080,http://localhost:5173}")
    private String origins;

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry
            .addMapping("/api/v1/**")
            .allowedOrigins(origins.split(","))
            .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS");
    }
}
