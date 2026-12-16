package com.finapp.javabackend.config;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.StreamReadConstraints;
import org.springframework.boot.jackson2.autoconfigure.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class JsonSafetyConfiguration {
    @Bean Jackson2ObjectMapperBuilderCustomizer boundedJson() {
        // Rejected deeply nested documents, oversized numeric literals and duplicate security-sensitive fields.
        return builder -> builder.postConfigurer(mapper -> {
            mapper.getFactory().setStreamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(64).maxNumberLength(128).maxStringLength(6 * 1024 * 1024).build());
            mapper.enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
        });
    }
}
